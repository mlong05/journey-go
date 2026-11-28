package com.journeygo.modules.user.controller;

import com.journeygo.modules.audit.service.SystemAuditLogService;
import com.journeygo.modules.auth.dto.UserResponse;
import com.journeygo.modules.user.dto.AdminUpdateUserRequest;
import com.journeygo.modules.user.dto.UpdateRoleRequest;
import com.journeygo.modules.user.dto.UpdateUserStatusRequest;
import com.journeygo.modules.user.entity.Role;
import com.journeygo.modules.user.service.UserService;
import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Phase 3.2 — RBAC cho {@code UserController} (quản lý người dùng — chỉ ADMIN).
 *
 * <p>Kiểm chứng:
 * <ul>
 *   <li>Mọi endpoint quản lý user đều chỉ ADMIN.</li>
 *   <li>Tourist / đối tác / kiểm duyệt viên đều bị 403 kể cả khi đã đăng nhập.</li>
 * </ul>
 */
@WebMvcTest(controllers = UserController.class)
@Import(RbacTestConfig.class)
class UserControllerRbacTest extends AbstractRbacWebMvcTest {

    @MockBean
    private UserService userService;

    @MockBean
    private com.journeygo.common.service.CloudinaryService cloudinaryService;

    @MockBean
    private SystemAuditLogService auditLogService;

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem danh sach nguoi dung")
    void touristCannotListUsers() throws Exception {
        mockMvc.perform(get("/api/v1/users").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(userService, never()).getAllUsers(any(), any(), any(), any());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc xem chi tiet nguoi dung khac")
    void touristCannotReadOtherUser() throws Exception {
        mockMvc.perform(get("/api/v1/users/9").with(user(SecurityTestSupport.tourist(1L))))
                .andExpect(status().isForbidden());

        verify(userService, never()).getUserById(anyLong());
    }

    @Test
    @DisplayName("3.2 - du khach KHONG duoc doi vai tro cua nguoi khac")
    void touristCannotChangeRole() throws Exception {
        mockMvc.perform(patch("/api/v1/users/9/role")
                        .with(user(SecurityTestSupport.tourist(1L)))
                        .contentType("application/json")
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isForbidden());

        verify(userService, never()).updateUserRole(anyLong(), any(), anyLong());
    }

    @Test
    @DisplayName("3.2 - doi tac KHONG duoc khoa tai khoan nguoi dung")
    void providerCannotDeactivateUser() throws Exception {
        mockMvc.perform(post("/api/v1/users/9/deactivate")
                        .with(user(SecurityTestSupport.provider(1L))))
                .andExpect(status().isForbidden());

        verify(userService, never()).setUserActiveStatus(anyLong(), anyBoolean(), anyLong());
    }

    @Test
    @DisplayName("3.2 - Admin duoc doi vai tro nguoi dung")
    void adminCanChangeRole() throws Exception {
        when(userService.updateUserRole(eq(9L), any(UpdateRoleRequest.class), eq(1L)))
                .thenReturn(UserResponse.builder()
                        .id(9L)
                        .email("b@gmail.com")
                        .role(Role.valueOf(Role.CONTENT_PROVIDER))
                        .build());

        mockMvc.perform(patch("/api/v1/users/9/role")
                        .with(user(SecurityTestSupport.admin(1L)))
                        .contentType("application/json")
                        .content("{\"role\":\"CONTENT_PROVIDER\"}"))
                .andExpect(status().isOk());

        verify(userService).updateUserRole(eq(9L), any(UpdateRoleRequest.class), eq(1L));
        verify(auditLogService).logSuccess(any(), anyString(), any(), anyString(), anyString(),
                any(), anyString());
    }

    @Test
    @DisplayName("3.2 - Admin duoc khoa tai khoan nguoi dung")
    void adminCanDeactivateUser() throws Exception {
        when(userService.setUserActiveStatus(eq(9L), eq(false), eq(1L))).thenReturn(null);

        mockMvc.perform(post("/api/v1/users/9/deactivate")
                        .with(user(SecurityTestSupport.admin(1L))))
                .andExpect(status().isOk());

        verify(userService).setUserActiveStatus(9L, false, 1L);
    }

    @Test
    @DisplayName("3.2 - Admin duoc cap nhat thong tin nguoi dung")
    void adminCanUpdateUser() throws Exception {
        when(userService.updateUser(eq(9L), any(AdminUpdateUserRequest.class), eq(1L)))
                .thenReturn(null);

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/v1/users/9")
                        .with(user(SecurityTestSupport.admin(1L)))
                        .contentType("application/json")
                        .content("{\"fullName\":\"Nguyen Van B\"}"))
                .andExpect(status().isOk());

        verify(userService).updateUser(eq(9L), any(AdminUpdateUserRequest.class), eq(1L));
    }

    @Test
    @DisplayName("3.2 - quản lý nguoi dung BAT BUOC dang nhap")
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/users"))
                .andExpect(status().isUnauthorized());
    }
}
