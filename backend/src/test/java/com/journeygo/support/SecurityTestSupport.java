package com.journeygo.support;

import com.journeygo.security.UserPrincipal;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

/**
 * Tiện ích dùng chung cho các test RBAC / IDOR (Phase 3.2).
 *
 * <p>Cung cấp:
 * <ul>
 *   <li>Tạo {@link UserPrincipal} với role bất kỳ (TOURIST / ADMIN / CONTENT_PROVIDER / CONTENT_MODERATOR).</li>
 *   <li>Biến {@code UserPrincipal} thành {@code Authentication} để dùng với
 *       {@code SecurityMockMvcRequestPostProcessors.user(...)}.</li>
 * </ul>
 */
public final class SecurityTestSupport {

    private SecurityTestSupport() {
    }

    /** Tạo principal với đúng một role (không có prefix {@code ROLE_}). */
    public static UserPrincipal principal(long id, String role) {
        return new UserPrincipal(
                id,
                "user" + id + "@journeygo.test",
                "hashed-password",
                "Test User " + id,
                true,
                List.of(new SimpleGrantedAuthority("ROLE_" + role))
        );
    }

    public static UserPrincipal tourist(long id) {
        return principal(id, "TOURIST");
    }

    public static UserPrincipal admin(long id) {
        return principal(id, "ADMIN");
    }

    public static UserPrincipal provider(long id) {
        return principal(id, "CONTENT_PROVIDER");
    }

    public static UserPrincipal moderator(long id) {
        return principal(id, "CONTENT_MODERATOR");
    }
}
