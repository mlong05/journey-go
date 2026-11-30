package com.journeygo.modules.experience.entity;

import com.journeygo.modules.experience.entity.enums.SlotStatus;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "experience_slot", uniqueConstraints = {
        @UniqueConstraint(name = "uk_experience_slot_date", columnNames = {"experience_id", "slot_date"})
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@DynamicUpdate
public class ExperienceSlot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "experience_id", nullable = false)
    private Experience experience;

    @Column(name = "slot_date", nullable = false)
    private LocalDate slotDate;


    @Column(name = "max_tour_per_day", nullable = false)
    @Builder.Default
    private Integer maxTourPerDay = 0;


    /**
     * Số tour đã bán trên slot này.
     *
     * <p>⚠️ (CON-06 / Phase 3.1) {@code updatable = false} — cột này CHỈ được cập nhật
     * bằng câu UPDATE nguyên tử ({@code atomicReserveSlot} / {@code atomicReleaseSlot}).
     *
     * <p>Vì sao? Bulk UPDATE không cập nhật PersistenceContext ⇒ entity vẫn giữ giá trị CŨ.
     * Nếu Hibernate được phép flush cột này, nó sẽ ghi đè giá trị đúng trong DB bằng giá
     * trị cũ ⇒ MẤT CẬP NHẬT ⇒ overselling (xem {@code TourSlot.bookedCount}).
     */
    @Column(name = "booked_tour_count", nullable = false, updatable = false)
    @Builder.Default
    private Integer bookedTourCount = 0;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    @Builder.Default
    private SlotStatus status = SlotStatus.AVAILABLE;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
    }
}
