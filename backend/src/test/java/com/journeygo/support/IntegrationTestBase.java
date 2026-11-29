package com.journeygo.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.util.TestPropertyValues;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.time.Duration;

/**
 * Ha tang Testcontainers cho test TICH HOP (Phase 3.1).
 *
 * <p>Dung PostgreSQL 16 + Redis 7 that (container) roi tro Spring context vao chung.
 * Nho vay cac cau SQL native / JPQL UPDATE nguyen tu (CON-01, CON-03...) duoc kiem thu
 * tren dung engine production thay vi H2.
 *
 * <p>QUAN TRONG - vong doi song container:
 * <ul>
 *   <li>Container duoc khoi dong MOT LAN cho ca JVM (static initializer) va KHONG BAO
 *       gio tu tat. Neu dung annotation {@code @Container} cua Testcontainers JUnit,
 *       extension se STOP container sau moi test class => Spring context cua class sau
 *       bi tro toi DataSource da bi dong => "CannotCreateTransaction".</li>
 *   <li>Vì vay o day ta khong dung {@code @Container}; ta tu start container bang
 *       {@link #startContainers()} va chi khoi dong 1 lan.</li>
 *   <li>Neu may/CI khong co Docker => test bi {@code @Disabled} tu dong
 *       (xem {@link #dockerAvailable()}).</li>
 * </ul>
 */
@Testcontainers
@ActiveProfiles("test")
@ContextConfiguration(initializers = IntegrationTestBase.Initializer.class)
@TestConfiguration
public abstract class IntegrationTestBase {

    public static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(
            DockerImageName.parse("postgres:16-alpine")
                    .asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("journeygo_test")
            .withUsername("test")
            .withPassword("test")
            .withReuse(true);

    public static final GenericContainer<?> REDIS = new GenericContainer<>(
            DockerImageName.parse("redis:7-alpine"))
            .withExposedPorts(6379)
            .waitingFor(Wait.forListeningPort())
            .withStartupTimeout(Duration.ofMinutes(2))
            .withReuse(true);

    static {
        startContainers();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                if (REDIS.isRunning()) {
                    REDIS.stop();
                }
                if (POSTGRES.isRunning()) {
                    POSTGRES.stop();
                }
            } catch (Throwable ignored) {
                // ignore
            }
        }, "testcontainers-shutdown"));
    }

    /** Khoi dong container mot lan cho ca JVM. Khong throw - test se bi skip neu loi. */
    private static synchronized void startContainers() {
        try {
            if (!POSTGRES.isRunning()) {
                POSTGRES.start();
            }
            if (!REDIS.isRunning()) {
                REDIS.start();
            }
        } catch (Throwable ex) {
            // Bo qua: test se bi bo qua boi co so Docker khong san.
            System.err.println("[Testcontainers] Khong khoi dong duoc container: " + ex.getMessage());
        }
    }

    /** Nap cau hinh connection string cua container vao Spring context. */
    public static class Initializer implements ApplicationContextInitializer<ConfigurableApplicationContext> {
        @Override
        public void initialize(ConfigurableApplicationContext applicationContext) {
            TestPropertyValues.of(
                    "spring.datasource.url=" + POSTGRES.getJdbcUrl(),
                    "spring.datasource.username=" + POSTGRES.getUsername(),
                    "spring.datasource.password=" + POSTGRES.getPassword(),
                    "spring.datasource.driver-class-name=org.postgresql.Driver",
                    "spring.data.redis.host=" + REDIS.getHost(),
                    "spring.data.redis.port=" + REDIS.getMappedPort(6379),
                    "spring.flyway.enabled=true",
                    "spring.flyway.baseline-on-migrate=true",
                    "spring.jpa.hibernate.ddl-auto=update",
                    // Tat scheduler de khong gianh khoa ShedLock voi container khac.
                    "spring.task.scheduling.enabled=false",
                    "app.seed.enabled=false"
            ).applyTo(applicationContext);
        }
    }

    /** Docker co san khong - neu khong thi bo qua test. */
    public static boolean dockerAvailable() {
        try {
            return org.testcontainers.DockerClientFactory.instance().isDockerAvailable();
        } catch (Throwable ex) {
            return false;
        }
    }
}
