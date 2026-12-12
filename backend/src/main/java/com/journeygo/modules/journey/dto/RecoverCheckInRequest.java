package com.journeygo.modules.journey.dto;

/** Yêu cầu check-in bù cho điểm đến bị quên check-in trong ngày tour. */
public record RecoverCheckInRequest(String reason) {}
