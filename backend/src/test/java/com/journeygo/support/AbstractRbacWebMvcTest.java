package com.journeygo.support;

import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Lớp nền cho bộ test RBAC / IDOR (Phase 3.2).
 *
 * <p>Lớp con khai báo {@code @WebMvcTest(controllers = XxxController.class)} và
 * {@code @Import(RbacTestConfig.class)} để nạp đúng filter chain của production.
 */
public abstract class AbstractRbacWebMvcTest {

    @Autowired
    protected MockMvc mockMvc;

    @BeforeEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }
}
