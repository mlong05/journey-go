package com.journeygo.security;

import com.journeygo.modules.user.entity.User;
import lombok.Getter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;
import java.util.Collections;

/**
 * Principal đang giữ thông tin user trong SecurityContext.
 *
 * <p>⚠️ SECURITY (SESSION-01): mang theo {@code webSessionId} (sessionId của phiên
 * Web đang hoạt động) để {@code JwtAuthenticationFilter} so sánh với claim {@code sid}
 * của access token mà KHÔNG cần query DB thêm lần nữa.
 */
@Getter
public class UserPrincipal implements UserDetails {

    private final Long id;
    private final String email;
    private final String password;
    private final String fullName;
    private final boolean active;
    /** SessionId của phiên Web đang hoạt động (null = không có phiên Web / phiên Mobile). */
    private final String webSessionId;
    private final Collection<? extends GrantedAuthority> authorities;

    public UserPrincipal(Long id,
                         String email,
                         String password,
                         String fullName,
                         boolean active,
                         String webSessionId,
                         Collection<? extends GrantedAuthority> authorities) {
        this.id = id;
        this.email = email;
        this.password = password;
        this.fullName = fullName;
        this.active = active;
        this.webSessionId = webSessionId;
        this.authorities = authorities;
    }

    /**
     * Constructor không có phiên Web (dùng trong test / mobile).
     */
    public UserPrincipal(Long id,
                         String email,
                         String password,
                         String fullName,
                         boolean active,
                         Collection<? extends GrantedAuthority> authorities) {
        this(id, email, password, fullName, active, null, authorities);
    }

    public static UserPrincipal create(User user) {
        String roleName = (user.getRole() != null && user.getRole().getName() != null)
                ? user.getRole().getName()
                : com.journeygo.modules.user.entity.Role.TOURIST;
        GrantedAuthority authority = new SimpleGrantedAuthority("ROLE_" + roleName);

        return new UserPrincipal(
                user.getId(),
                user.getEmail(),
                user.getPassword(),
                user.getFullName(),
                user.isActive(),
                user.getWebSessionId(),
                Collections.singletonList(authority)
        );
    }

    @Override
    public String getUsername() {
        return email;
    }

    @Override
    public String getPassword() {
        return password;
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return authorities;
    }

    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    public boolean isAccountNonLocked() {
        return active;
    }

    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    public boolean isEnabled() {
        return active;
    }
}
