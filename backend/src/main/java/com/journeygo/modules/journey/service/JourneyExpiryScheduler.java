package com.journeygo.modules.journey.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Tự động chốt các hành trình đã quá 23:59 ngày cuối tour ({@code experienceEndDate < today})
 * vào 00:05 hằng ngày theo giờ Việt Nam.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JourneyExpiryScheduler {

    private final JourneyService journeyService;

    @Scheduled(cron = "0 5 0 * * *", zone = "Asia/Ho_Chi_Minh")
    public void closeExpiredJourneysDaily() {
        int closed = journeyService.closeExpiredJourneys();
        if (closed > 0) {
            log.info("[JourneyExpiryScheduler] Đã tự động chốt {} hành trình quá hạn ngày cuối tour", closed);
        }
    }
}
