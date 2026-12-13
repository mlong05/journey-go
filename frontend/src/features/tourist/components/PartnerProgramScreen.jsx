"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, LayoutDashboard, LogIn } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import TouristShell from "./TouristShell";
import { useTouristSession } from "../hooks/useTouristSession";
import { useT } from "@/i18n";

const EASE = [0.22, 1, 0.36, 1];
const VIEWPORT = { once: true, amount: 0.16 };

const TRUST_KEYS = ["home.partner.trust.1", "home.partner.trust.2", "home.partner.trust.3"];

const HERO_CAROUSEL_SLIDES = [
  { src: "/image/vanmieu-khuevancac.jpg", altKey: "home.partner.hero.altVanMieu" },
  { src: "/image/hoian-lanterns.jpg", altKey: "home.partner.hero.altHoiAn" },
  { src: "/image/trangan-boats.jpg", altKey: "home.partner.type.agency.title" },
  { src: "/image/hagiang-nhoque.jpg", altKey: "home.partner.type.agency.title" },
  { src: "/image/vietnam-phin-coffee.jpg", altKey: "home.partner.type.experience.title" },
];

const BENEFIT_SLIDES = [
  { src: "/image/hero/hoian-chuacau.jpg", altKey: "home.partner.benefits.altChuaCau" },
  { src: "/image/quangphucau-incense.jpg", altKey: "home.partner.type.experience.title" },
  { src: "/image/sapa-terraces.jpg", altKey: "home.partner.type.agency.title" },
];

/** Khớp với điều kiện của biểu mẫu đăng ký (giai đoạn 2). */
const PARTNER_TYPES = [
  {
    id: "agency",
    accentBar: "bg-teal-700",
    dotColor: "bg-teal-700",
    titleKey: "home.partner.type.agency.title",
    descKey: "home.partner.type.agency.desc",
    docKeys: [
      "home.partner.type.agency.doc1",
      "home.partner.type.agency.doc2",
      "home.partner.type.agency.doc3",
      "home.partner.type.agency.doc4",
    ],
  },
  {
    id: "experience",
    accentBar: "bg-orange-600",
    dotColor: "bg-orange-600",
    titleKey: "home.partner.type.experience.title",
    descKey: "home.partner.type.experience.desc",
    docKeys: [
      "home.partner.type.experience.doc1",
      "home.partner.type.experience.doc2",
    ],
  },
];

const COMMON_REQ_KEYS = [
  "home.partner.commonReq.1",
  "home.partner.commonReq.2",
  "home.partner.commonReq.3",
];

const BENEFITS = [
  ["home.partner.benefit.1.title", "home.partner.benefit.1.text"],
  ["home.partner.benefit.2.title", "home.partner.benefit.2.text"],
  ["home.partner.benefit.3.title", "home.partner.benefit.3.text"],
  ["home.partner.benefit.4.title", "home.partner.benefit.4.text"],
];

/** Cùng 4 bước với khối "Mở tour trải nghiệm" ở trang chủ. */
const PROCESS = [
  ["01", "home.partner.process.1.title", "home.partner.process.1.text"],
  ["02", "home.partner.process.2.title", "home.partner.process.2.text"],
  ["03", "home.partner.process.3.title", "home.partner.process.3.text"],
  ["04", "home.partner.process.4.title", "home.partner.process.4.text"],
];

const FAQ = [
  ["home.partner.faq.1.q", "home.partner.faq.1.a"],
  ["home.partner.faq.2.q", "home.partner.faq.2.a"],
  ["home.partner.faq.3.q", "home.partner.faq.3.a"],
  ["home.partner.faq.4.q", "home.partner.faq.4.a"],
  ["home.partner.faq.5.q", "home.partner.faq.5.a"],
  ["home.partner.faq.6.q", "home.partner.faq.6.a"],
  ["home.partner.faq.7.q", "home.partner.faq.7.a"],
  ["home.partner.faq.8.q", "home.partner.faq.8.a"],
];

/** Chuyển ảnh crossfade + zoom nhẹ (Ken Burns), tự dừng khi rê chuột hoặc giảm chuyển động. */
function CrossfadePhoto({
  slides,
  sizes,
  intervalMs = 5200,
  delayMs = 0,
  priorityFirst = false,
  showControls = false,
  imgClassName = "",
}) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (reduced || paused || slides.length <= 1) return undefined;
    let timerId;
    const startId = setTimeout(() => {
      setIndex((i) => (i + 1) % slides.length);
      timerId = setInterval(() => {
        setIndex((i) => (i + 1) % slides.length);
      }, intervalMs);
    }, intervalMs + delayMs);
    return () => {
      clearTimeout(startId);
      if (timerId) clearInterval(timerId);
    };
  }, [slides.length, intervalMs, delayMs, paused, reduced]);

  const current = slides[index] || slides[0];

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <AnimatePresence initial={false} mode="sync">
        <motion.div
          key={current.src}
          initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 1.06 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.02 }}
          transition={{ duration: reduced ? 0.2 : 0.9, ease: EASE }}
          className="absolute inset-0"
        >
          <Image
            src={current.src}
            alt={current.alt || ""}
            fill
            priority={priorityFirst && index === 0}
            sizes={sizes}
            className={`object-cover ${imgClassName}`}
          />
        </motion.div>
      </AnimatePresence>

      {showControls && slides.length > 1 && (
        <div className="absolute right-5 top-5 z-10 flex items-center gap-1.5 rounded-full bg-slate-950/35 px-2.5 py-1.5 backdrop-blur-sm">
          {slides.map((s, i) => (
            <button
              key={s.src}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Slide ${i + 1}`}
              aria-pressed={i === index}
              className={`h-1.5 cursor-pointer rounded-full transition-all duration-300 ${i === index ? "w-6 bg-white" : "w-1.5 bg-white/45 hover:bg-white/75"
                }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Nút chính theo vai trò người xem:
 *  • chưa đăng nhập / du khách → Đăng ký đối tác
 *  • đối tác đã đăng nhập      → Vào trang đối tác
 *  • admin / kiểm duyệt viên   → không hiện nút đăng ký
 */
function useCta() {
  const t = useT();
  const { ready, role, isStaff } = useTouristSession();
  if (!ready) return { kind: "loading" };
  if (role === "content_provider") return { kind: "provider", href: ROUTES.PROVIDER, label: t("home.partner.cta.dashboard"), Icon: LayoutDashboard };
  if (isStaff) return { kind: "staff" };
  return { kind: "register", href: ROUTES.PARTNER_REGISTER, label: t("home.partner.cta.register"), Icon: ArrowRight };
}

function CtaButton({ tone = "orange", size = "md", className = "" }) {
  const cta = useCta();
  if (cta.kind === "loading") return <span className={`inline-block h-12 w-48 ${className}`} aria-hidden="true" />;
  if (cta.kind === "staff") return null;
  const cls = tone === "orange"
    ? "bg-orange-600 text-white shadow-[0_10px_24px_-10px_rgba(234,88,12,0.55)] hover:-translate-y-0.5 hover:bg-orange-700 hover:shadow-[0_14px_28px_-10px_rgba(234,88,12,0.65)]"
    : "bg-white text-teal-900 shadow-sm hover:-translate-y-0.5 hover:bg-teal-50";
  const sz = size === "sm" ? "h-9 px-4 text-sm" : "h-12 px-6 text-[15px]";
  return (
    <Link href={cta.href} className={`group inline-flex items-center justify-center gap-2 rounded-xl font-bold transition-all duration-200 active:translate-y-0 active:scale-[0.98] ${sz} ${cls} ${className}`}>
      {cta.label}<cta.Icon size={16} className="transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" />
    </Link>
  );
}

function SectionHead({ eyebrow, title, description, children }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={VIEWPORT}
      transition={{ duration: 0.55, ease: EASE }}
      className="mb-10 flex flex-col gap-5 md:flex-row md:items-end md:justify-between"
    >
      <div className="max-w-2xl">
        <p className="inline-flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.14em] text-orange-700 sm:text-[13px]">
          <span className="h-[2px] w-6 bg-orange-600" aria-hidden="true" />
          {eyebrow}
        </p>
        <h2 className="mt-2.5 text-[26px] font-extrabold leading-[1.18] tracking-tight text-slate-900 text-balance sm:text-[34px]">{title}</h2>
        {description && <p className="mt-3 text-[15px] leading-relaxed text-slate-600 sm:text-base">{description}</p>}
      </div>
      {children}
    </motion.div>
  );
}

/** Vòng xoay ảnh 3D ngang: ảnh chính ở giữa, 2 ảnh hai bên lùi sâu, xoay vòng tròn mượt qua lại. */
function HeroCircularCarousel({ slides }) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  useEffect(() => {
    if (reduced || paused || count <= 1) return undefined;
    const id = setInterval(() => {
      setActive((prev) => (prev + 1) % count);
    }, 3600);
    return () => clearInterval(id);
  }, [count, paused, reduced]);

  const step = (delta) => setActive((prev) => (prev + delta + count) % count);

  return (
    <div
      className="relative mx-auto w-full max-w-[520px] select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="relative mx-auto h-[370px] w-full sm:h-[410px]"
        style={{ perspective: "1200px" }}
      >
        {slides.map((slide, idx) => {
          let offset = (idx - active + count) % count;
          if (offset > Math.floor(count / 2)) offset -= count;

          const isCenter = offset === 0;
          const isSide = Math.abs(offset) === 1;

          const x = isCenter ? "0%" : offset === 1 ? "42%" : offset === -1 ? "-42%" : offset > 0 ? "62%" : "-62%";
          const scale = isCenter ? 1 : isSide ? 0.82 : 0.66;
          const rotateY = isCenter ? 0 : offset > 0 ? -18 : 18;
          const opacity = isCenter ? 1 : isSide ? 0.68 : 0;
          const zIndex = isCenter ? 30 : isSide ? 20 : 10;

          return (
            <motion.button
              key={slide.src}
              type="button"
              onClick={() => setActive(idx)}
              aria-label={slide.alt || `Slide ${idx + 1}`}
              aria-current={isCenter ? "true" : undefined}
              initial={false}
              animate={{ x, scale, rotateY, opacity }}
              transition={{ duration: reduced ? 0.15 : 0.72, ease: EASE }}
              style={{ zIndex, transformStyle: "preserve-3d" }}
              className={`absolute left-1/2 top-1/2 aspect-[3/4] w-[62%] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-teal-950 ring-1 transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 ${
                isCenter
                  ? "cursor-default shadow-[0_24px_50px_-14px_rgba(2,24,22,0.65)] ring-white/40"
                  : isSide
                    ? "cursor-pointer shadow-xl ring-white/20 hover:ring-white/40"
                    : "pointer-events-none ring-transparent"
              }`}
            >
              <Image
                src={slide.src}
                alt={slide.alt || ""}
                fill
                priority={idx === 0}
                sizes="(min-width: 1024px) 26vw, 60vw"
                className="object-cover"
              />
              {!isCenter && <span className="pointer-events-none absolute inset-0 bg-teal-950/25" aria-hidden="true" />}
            </motion.button>
          );
        })}
      </div>

      {/* Thanh điều hướng vòng xoay gọn phía dưới */}
      <div className="mt-4 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => step(-1)}
          aria-label="Previous"
          className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20"
        >
          <ChevronLeft size={16} />
        </button>
        <div className="flex items-center gap-1.5">
          {slides.map((s, i) => (
            <button
              key={s.src}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Slide ${i + 1}`}
              aria-pressed={i === active}
              className={`h-1.5 cursor-pointer rounded-full transition-all duration-300 ${
                i === active ? "w-6 bg-orange-300" : "w-1.5 bg-white/35 hover:bg-white/65"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => step(1)}
          aria-label="Next"
          className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

function Hero() {
  const t = useT();
  const cta = useCta();
  const reduced = useReducedMotion();
  const carouselSlides = HERO_CAROUSEL_SLIDES.map((s) => ({ src: s.src, alt: t(s.altKey) }));

  return (
    <section className="relative overflow-hidden bg-[linear-gradient(160deg,#0a524c_0%,#0f6f67_58%,#13857a_100%)] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(840px_360px_at_92%_-10%,rgba(234,106,18,0.22),transparent_60%)]" />
      <div className="relative mx-auto grid max-w-page items-center gap-10 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.06fr_0.94fr] lg:px-8 lg:py-16">
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="min-w-0"
        >
          <p className="inline-flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.14em] text-orange-200 sm:text-[13px]">
            <span className="h-[2px] w-6 bg-orange-300" aria-hidden="true" />
            {t("home.partner.hero.badge")}
          </p>
          <h1 className="mt-4 max-w-[18ch] text-[clamp(30px,3.8vw,46px)] font-extrabold leading-[1.12] tracking-tight text-balance">
            {t("home.partner.hero.title")}
          </h1>
          <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-teal-50/90 sm:text-base">
            {t("home.partner.hero.desc")}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <CtaButton />
            <a href="#quy-trinh" className="inline-flex h-12 items-center justify-center rounded-xl border border-white/30 bg-white/10 px-6 text-[15px] font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/20">
              {t("home.partner.hero.viewProcess")}
            </a>
          </div>
          {cta.kind === "staff" && (
            <p className="mt-3.5 text-sm text-teal-50/85">{t("home.partner.hero.staffNote")}</p>
          )}
          <ul className="mt-9 flex flex-wrap items-center gap-y-2 border-t border-white/15 pt-5 text-sm font-medium text-teal-50/90">
            {TRUST_KEYS.map((key, idx) => (
              <li key={key} className="inline-flex items-center">
                {idx > 0 && <span className="mx-3.5 h-3.5 w-px bg-white/25" aria-hidden="true" />}
                {t(key)}
              </li>
            ))}
          </ul>
        </motion.div>

        <motion.div
          initial={reduced ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.1, ease: EASE }}
          className="hidden sm:block"
        >
          <HeroCircularCarousel slides={carouselSlides} />
        </motion.div>
      </div>
    </section>
  );
}

function PartnerTypes() {
  const t = useT();
  const reduced = useReducedMotion();
  return (
    <section id="doi-tuong" className="scroll-mt-32 bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <SectionHead eyebrow={t("home.partner.types.eyebrow")} title={t("home.partner.types.title")} description={t("home.partner.types.desc")} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
          {PARTNER_TYPES.map((type, idx) => (
            <motion.article
              key={type.id}
              initial={reduced ? false : { opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.55, delay: idx * 0.1, ease: EASE }}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-1 hover:border-slate-300 hover:shadow-[0_18px_40px_-22px_rgba(15,23,42,0.16)]"
            >
              <div className={`h-1.5 w-full ${type.accentBar}`} aria-hidden="true" />
              <div className="flex flex-1 flex-col p-6 sm:p-8">
                <h3 className="text-xl font-extrabold leading-snug tracking-tight text-slate-900 sm:text-[23px]">{t(type.titleKey)}</h3>
                <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600">{t(type.descKey)}</p>

                <div className="mt-6 flex-1 border-t border-slate-200/80 pt-5">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
                    {t("home.partner.types.docsTitle")}
                  </p>
                  <ul className="mt-3 divide-y divide-slate-100">
                    {type.docKeys.map((docKey) => (
                      <li key={docKey} className="flex items-start gap-3 py-3 text-[15px] leading-snug text-slate-800 first:pt-1 last:pb-0">
                        <span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${type.dotColor}`} aria-hidden="true" />
                        <span className="font-medium text-slate-800">{t(docKey)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </motion.article>
          ))}
        </div>

        <motion.div
          initial={reduced ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT}
          transition={{ duration: 0.5, delay: 0.12, ease: EASE }}
          className="mt-8 rounded-2xl border border-slate-200 bg-slate-50/90 p-5 sm:px-7 sm:py-5"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-7">
            <div className="flex shrink-0 items-center gap-3">
              <span className="h-5 w-1 rounded-full bg-teal-700" aria-hidden="true" />
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-teal-900">
                {t("home.partner.types.commonTitle")}
              </p>
            </div>
            <ul className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-slate-200">
              {COMMON_REQ_KEYS.map((key, idx) => (
                <li
                  key={key}
                  className={`text-[14.5px] font-medium text-slate-800 ${idx > 0 ? "sm:pl-5" : ""} ${idx < COMMON_REQ_KEYS.length - 1 ? "sm:pr-5" : ""}`}
                >
                  {t(key)}
                </li>
              ))}
            </ul>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function Benefits() {
  const t = useT();
  const reduced = useReducedMotion();
  const benefitSlides = BENEFIT_SLIDES.map((s) => ({ src: s.src, alt: t(s.altKey) }));

  return (
    <section id="quyen-loi" className="scroll-mt-32 bg-[#f4f7f6] py-16 sm:py-24">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <SectionHead eyebrow={t("home.partner.benefits.eyebrow")} title={t("home.partner.benefits.title")} description={t("home.partner.benefits.desc")} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.05fr_1fr] lg:gap-8">
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT}
            transition={{ duration: 0.6, ease: EASE }}
            className="relative min-h-[340px] overflow-hidden rounded-2xl bg-teal-950 shadow-[0_18px_40px_-24px_rgba(15,23,42,0.35)] lg:min-h-[430px]"
          >
            <CrossfadePhoto
              slides={benefitSlides}
              sizes="(min-width: 1024px) 46vw, 100vw"
              intervalMs={5200}
              showControls
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-6 sm:p-8">
              <p className="max-w-md text-xl font-bold leading-snug text-white text-balance sm:text-2xl">{t("home.partner.benefits.captionText")}</p>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {BENEFITS.map(([titleKey, textKey], idx) => (
              <motion.div
                key={titleKey}
                initial={reduced ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={VIEWPORT}
                transition={{ duration: 0.5, delay: idx * 0.07, ease: EASE }}
                className="group flex flex-col rounded-2xl border border-slate-200/90 bg-white p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-[0_14px_30px_-18px_rgba(15,118,110,0.22)]"
              >
                <span className="h-[3px] w-8 rounded-full bg-teal-700/80 transition-all duration-300 group-hover:w-12 group-hover:bg-orange-600" aria-hidden="true" />
                <h3 className="mt-4 text-[17px] font-bold leading-snug text-slate-900">{t(titleKey)}</h3>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-slate-600">{t(textKey)}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Process() {
  const t = useT();
  const reduced = useReducedMotion();
  return (
    <section id="quy-trinh" className="scroll-mt-32 bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <SectionHead eyebrow={t("home.partner.process.eyebrow")} title={t("home.partner.process.title")} description={t("home.partner.process.desc")}>
          <CtaButton />
        </SectionHead>
        <ol className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          {PROCESS.map(([step, titleKey, textKey], idx) => (
            <motion.li
              key={titleKey}
              initial={reduced ? false : { opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.5, delay: idx * 0.08, ease: EASE }}
              className="group border-t-2 border-slate-200 pt-5 transition-colors duration-300 hover:border-teal-700"
            >
              <span className="text-xs font-bold tracking-[0.14em] text-orange-700 tabular-nums">{step}</span>
              <h3 className="mt-3 text-[17px] font-bold leading-snug text-slate-900">{t(titleKey)}</h3>
              <p className="mt-2.5 text-[14.5px] leading-relaxed text-slate-600">{t(textKey)}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Faq() {
  const t = useT();
  const reduced = useReducedMotion();
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section id="hoi-dap" className="scroll-mt-32 bg-[#f4f7f6] py-16 sm:py-24">
      <div className="mx-auto grid max-w-page grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:px-8">
        <SectionHead eyebrow={t("home.partner.faq.eyebrow")} title={t("home.partner.faq.title")} description={t("home.partner.faq.desc")} />
        <div className="min-w-0 space-y-3">
          {FAQ.map(([qKey, aKey], idx) => {
            const open = openIndex === idx;
            return (
              <motion.div
                key={qKey}
                initial={reduced ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={VIEWPORT}
                transition={{ duration: 0.4, delay: Math.min(idx * 0.04, 0.24), ease: EASE }}
                className={`overflow-hidden rounded-2xl border bg-white transition-colors duration-200 ${open ? "border-teal-200 shadow-[0_8px_22px_-16px_rgba(15,118,110,0.3)]" : "border-slate-200 hover:border-slate-300"
                  }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(open ? -1 : idx)}
                  aria-expanded={open}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-4.5 text-left text-[15px] font-bold text-slate-900"
                >
                  <span>{t(qKey)}</span>
                  <ChevronDown
                    size={18}
                    className={`shrink-0 text-slate-400 transition-transform duration-300 ${open ? "rotate-180 text-teal-700" : ""}`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div
                      initial={reduced ? { opacity: 1 } : { height: 0, opacity: 0 }}
                      animate={reduced ? { opacity: 1 } : { height: "auto", opacity: 1 }}
                      exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: EASE }}
                      className="overflow-hidden"
                    >
                      <p className="px-6 pb-5 text-[14.5px] leading-relaxed text-slate-600">{t(aKey)}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  const t = useT();
  const cta = useCta();
  const reduced = useReducedMotion();
  return (
    <section className="bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT}
          transition={{ duration: 0.6, ease: EASE }}
          className="rounded-2xl bg-[linear-gradient(160deg,#0a524c_0%,#0f6f67_70%)] px-6 py-14 text-center text-white sm:px-12 sm:py-16"
        >
          <h2 className="mx-auto max-w-2xl text-[26px] font-extrabold leading-tight tracking-tight text-balance sm:text-[36px]">{t("home.partner.final.title")}</h2>
          <p className="mx-auto mt-4 max-w-xl text-[15.5px] leading-relaxed text-teal-50/90">{t("home.partner.final.desc")}</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <CtaButton tone="light" />
            {cta.kind === "register" && (
              <Link href={ROUTES.LOGIN} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 px-6 text-[15px] font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/20">
                <LogIn size={16} />{t("home.partner.final.alreadyPartner")}
              </Link>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/** Trang /partner-program — giới thiệu chương trình đối tác, dùng chung khung với trang du khách. */
export default function PartnerProgramScreen() {
  return (
    <TouristShell>
      <Hero />
      <PartnerTypes />
      <Benefits />
      <Process />
      <Faq />
      <FinalCta />
    </TouristShell>
  );
}
