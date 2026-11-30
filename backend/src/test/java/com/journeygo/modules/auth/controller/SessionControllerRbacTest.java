package com.journeygo.modules.auth.controller;

import com.journeygo.support.AbstractRbacWebMvcTest;
import com.journeygo.support.RbacTestConfig;
import com.journeygo.support.SecurityTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ⚠️ SECURITY (SESSION-01): endpoint heartbeat {@code /api/v1/session/ping}.
 *
 * <p>Ranh giới quan trọng: endpoint này KHÔNG nằm trong {@code /api/v1/auth/**}
 * (vốn PUBLIC) ⇒ bắt buộc phải có JWT hợp lệ.
 */
@WebMvcTest(controllers = SessionController.class)
@Import(RbacTestConfig.class)
class SessionControllerRbacTest extends AbstractRbacWebMvcTest {

    @Test
    @DisplayName("SESSION-01: /session/ping BAT BUOC dang nhap (khong co JWT => 401)")
    void pingRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/session/ping"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("SESSION-01: /session/ping tra 200 khi phien con hieu luc")
    void pingReturnsOkWhenSessionAlive() throws Exception {
        mockMvc.perform(get("/api/v1/session/ping")
                        .with(user(SecurityTestSupport.tourist(42L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
    }
}
