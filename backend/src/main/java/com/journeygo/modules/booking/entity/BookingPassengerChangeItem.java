package com.journeygo.modules.booking.entity;

import com.journeygo.modules.tour.entity.GuestType;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Chi tiết MỘT hành khách bị thay đổi trong một lô yêu cầu đổi hành khách.
 *
 * <p>Mô hình HEADER + ITEMS:
 * <ul>
 *   <li>{@link BookingPassengerChange} (header) — 1 yêu cầu = 1 lô đổi 1..N hành khách.</li>
 *   <li>{@link BookingPassengerChangeItem} (item) — mỗi dòng là 1 hành khách bị thay,
 *       kèm dữ liệu TRƯỚC / SAU và chênh lệch giá riêng.</li>
 * </ul>
 *
 * <p>⚠️ {@link #oldData} / {@link #newData} lưu JSON snapshot của hành khách tương ứng
 * (mô hình cũ chỉ lưu ở header, giờ lưu ở từng item).
 */
@Entity
@Table(name = "booking_passenger_change_items", indexes = {
        @Index(name = "idx_bpci_change", columnList = "change_id"),
        @Index(name = "idx_bpci_passenger", columnList = "passenger_id")
})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class BookingPassengerChangeItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Lô yêu cầu chứa item này. */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "change_id", nullable = false)
    private BookingPassengerChange change;

    /** Hành khách bị thay thế. */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "passenger_id", nullable = false)
    private BookingPassenger passenger;

    /** JSON hành khách TRƯỚC khi thay đổi. */
    @Column(name = "old_data", columnDefinition = "TEXT")
    private String oldData;

    /** JSON hành khách MỚI (đề xuất thay thế). */
    @Column(name = "new_data", columnDefinition = "TEXT")
    private String newData;

    /** Chênh lệch giá của riêng item này (newPrice - oldPrice). */
    @Column(name = "price_delta", nullable = false, precision = 12, scale = 2)
    @Builder.Default
    private BigDecimal priceDelta = BigDecimal.ZERO;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        this.createdAt = Instant.now();
        if (this.priceDelta == null) {
            this.priceDelta = BigDecimal.ZERO;
        }
    }
}
