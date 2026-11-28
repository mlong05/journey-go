package com.journeygo.modules.tour.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Slot bán của tour theo ngày khởi hành — sinh khi Moderator duyệt tour.
 * Tour nhiều ngày: chỗ được giữ suốt các ngày của tour, slot gắn với ngày khởi hành.
 */
@Entity
@Table(name = "tour_slots", uniqueConstraints = @UniqueConstraint(
        name = "uk_tour_slots_tour_date", columnNames = {"tour_id", "slot_date"}))
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@DynamicUpdate
public class TourSlot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "tour_id", nullable = false)
    private Tour tour;

    @Column(name = "slot_date", nullable = false)
    private LocalDate slotDate;

    /** Lấy theo "Số chỗ tối đa mỗi slot" ở bước 2. */
    @Column(name = "capacity", nullable = false)
    private Integer capacity;

    /**
     * Số chỗ đã giữ trên slot.
     *
     * <p>⚠️ (CON-06 / Phase 3.1) {@code updatable = false} — cột này CHỈ được cập nhật
     * bằng câu UPDATE nguyên tử ({@code atomicReserveSlots} / {@code atomicReleaseSlots} /
     * {@code atomicIncrementBookedCount}).
     *
     * <p>Vì sao KHÔNG cho phép ghi qua entity?
     * Bulk UPDATE không cập nhật PersistenceContext ⇒ entity vẫn giữ giá trị CŨ. Nếu
     * Hibernate được phép flush cột này, nó sẽ ghi đè giá trị đúng trong DB bằng giá trị
     * cũ của entity ⇒ MẤT CẬP NHẬT (lost update) ⇒ OVERSELLING.
     *
     * <p>Đã quan sát được bằng test tích hợp (BookingOversellingIT): 12 đơn đặt đồng
     * thời trên slot sức chứa 5 ⇒ cả 12 đều "thành công", nhưng {@code booked_count}
     * cuối cùng chỉ = 2 ⇒ sức chứa thực tế vượt quá {@code capacity}.
     *
     * <p>⇒ {@code updatable = false} khiến lỗi này KHÔNG THỂ xảy ra ở bất kỳ đâu trong hệ
     * thống, kể cả khi có người khác vô tình gọi {@code setBookedCount(...)} rồi
     * {@code save(...)}.
     */
    @Column(name = "booked_count", nullable = false, updatable = false)
    @Builder.Default
    private Integer bookedCount = 0;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private TourSlotStatus status = TourSlotStatus.OPEN;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
    }

    public boolean hasBookings() {
        return bookedCount != null && bookedCount > 0;
    }
}
