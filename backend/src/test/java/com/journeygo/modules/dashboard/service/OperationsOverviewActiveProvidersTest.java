package com.journeygo.modules.dashboard.service;

import com.journeygo.modules.dashboard.dto.OperationsOverviewResponse;
import com.journeygo.modules.providerprofile.entity.ProviderProfile;
import com.journeygo.modules.user.entity.User;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Kiểm thử KPI "Đối tác đang hoạt động" của trang Tổng quan vận hành (Admin).
 *
 * <p>⚠️ Hồi quy cho lỗi "9 vs 2" trên production:
 * thẻ KPI "Đối tác đang hoạt động" ghi 9, nhưng bấm "Xem đối tác" lại thấy 2 dòng —
 * vì KPI đếm "chủ tour có tour publish trong kỳ" còn trang đối tác hiển thị hàng đợi
 * đơn đăng ký ({@code PartnerApplication}).
 *
 * <p>⇒ Nay KPI đếm {@code ProviderProfile.active = true} — CÙNG nguồn với danh sách
 * ở tab "Đối tác đang hoạt động" của {@code /admin/partners}.
 */
@SpringBootTest
@ActiveProfiles("dev")
class OperationsOverviewActiveProvidersTest {

    @Autowired
    private OperationsOverviewService service;

    @PersistenceContext
    private EntityManager entityManager;

    private ProviderProfile seedProvider(boolean active) {
        User user = User.builder()
                .email("kpi-prov-" + UUID.randomUUID().toString().substring(0, 8) + "@test.local")
                .fullName("Đối Tác KPI Test")
                .active(true)
                .build();
        entityManager.persist(user);
        entityManager.flush();

        ProviderProfile profile = ProviderProfile.builder()
                .user(user)
                .providerName("Đối Tác KPI " + UUID.randomUUID().toString().substring(0, 6))
                .commissionRate(new BigDecimal("0.2000"))
                .active(active)
                .build();
        entityManager.persist(profile);
        entityManager.flush();
        return profile;
    }

    @Test
    @Transactional
    @DisplayName("KPI 'Đối tác đang hoạt động' = số hồ sơ ProviderProfile đang bật (không tính hồ sơ bị tạm ngưng)")
    void activeProviders_countsOnlyActiveProviderProfiles() {
        long before = service.overview("all", null, null, null).kpis().activeProviders();

        seedProvider(true);
        seedProvider(true);
        seedProvider(false); // bị tạm ngưng ⇒ KHÔNG được tính

        OperationsOverviewResponse response = service.overview("all", null, null, null);
        long after = response.kpis().activeProviders();

        assertEquals(before + 2, after,
                "KPI phải đếm đúng 2 hồ sơ đối tác vừa tạo ở trạng thái active");
    }

    @Test
    @Transactional
    @DisplayName("KPI 'Đối tác đang hoạt động' KHÔNG phụ thuộc khung thời gian ⇒ baseline bằng kỳ hiện tại")
    void activeProviders_isPeriodIndependent() {
        seedProvider(true);

        OperationsOverviewResponse all = service.overview("all", null, null, null);
        OperationsOverviewResponse monthly = service.overview("monthly", null, null, null);

        assertEquals(all.kpis().activeProviders(), monthly.kpis().activeProviders(),
                "Số đối tác đang hoạt động không phụ thuộc kỳ ⇒ 2 khung phải cho cùng con số");
        assertEquals(monthly.kpis().activeProviders(), monthly.previousKpis().activeProviders(),
                "Baseline phải BẰNG kỳ hiện tại (nếu không, badge % so sánh là vô nghĩa)");
    }

    @Test
    @Transactional
    @DisplayName("Số đối tác đang hoạt động tăng lên ⇒ KPI cũng tăng tương ứng (không phụ thuộc tour)")
    void activeProviders_increasesWhenProfileIsCreated() {
        long before = service.overview("all", null, null, null).kpis().activeProviders();

        seedProvider(true);

        long after = service.overview("all", null, null, null).kpis().activeProviders();
        assertTrue(after > before,
                "Tạo thêm hồ sơ đối tác đang hoạt động ⇒ KPI phải tăng");
    }
}
