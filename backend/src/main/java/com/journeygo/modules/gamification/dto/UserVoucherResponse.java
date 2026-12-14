package com.journeygo.modules.gamification.dto;

import com.journeygo.modules.gamification.entity.UserVoucher;
import com.journeygo.modules.gamification.entity.enums.UserVoucherStatus;
import lombok.Builder;

import java.time.Instant;
import java.time.LocalDate;

@Builder
public record UserVoucherResponse(
        Long id,
        Long userId,
        Long voucherId,
        String voucherCode,
        String voucherTitle,
        com.journeygo.modules.voucher.entity.enums.VoucherScope voucherScope,
        Long partnerId,
        Long partnerUserId,
        String partnerName,
        String userVoucherCode,
        Integer pointsSpent,
        UserVoucherStatus status,
        Instant redeemedAt,
        LocalDate expiryDate,
        Instant usedAt
) {
    public static UserVoucherResponse fromEntity(UserVoucher entity) {
        var voucher = entity.getVoucher();
        Long pId = (voucher != null && voucher.getPartner() != null) ? voucher.getPartner().getId() : null;
        Long pUserId = (voucher != null && voucher.getPartner() != null && voucher.getPartner().getUser() != null)
                ? voucher.getPartner().getUser().getId()
                : null;
        String pName = (voucher != null && voucher.getPartner() != null)
                ? voucher.getPartner().getProviderName()
                : null;
        return UserVoucherResponse.builder()
                .id(entity.getId())
                .userId(entity.getUserId())
                .voucherId(voucher != null ? voucher.getId() : null)
                .voucherCode(voucher != null ? voucher.getCode() : null)
                .voucherTitle(voucher != null ? voucher.getTitle() : null)
                .voucherScope(voucher != null ? voucher.getVoucherScope() : null)
                .partnerId(pId)
                .partnerUserId(pUserId)
                .partnerName(pName)
                .userVoucherCode(entity.getUserVoucherCode())
                .pointsSpent(entity.getPointsSpent())
                .status(entity.getStatus())
                .redeemedAt(entity.getRedeemedAt())
                .expiryDate(entity.getExpiryDate())
                .usedAt(entity.getUsedAt())
                .build();
    }
}
