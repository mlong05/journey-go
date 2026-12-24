"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_SILENCE_MS = 3000;
const COUNTDOWN_TICK_MS = 200;

function getSpeechRecognitionCtor() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function mapSpeechErrorToVietnamese(errorCode) {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Trình duyệt chưa được cấp quyền micro. Hãy cấp quyền micro ở thanh địa chỉ rồi thử lại.";
    case "audio-capture":
      return "Không tìm thấy thiết bị micro. Hãy kiểm tra lại kết nối micro của bạn.";
    case "no-speech":
      return "Chưa nghe thấy giọng nói. Bạn hãy thử nói gần micro hơn.";
    case "network":
      return "Lỗi kết nối khi nhận diện giọng nói. Vui lòng kiểm tra mạng và thử lại.";
    case "language-not-supported":
      return "Trình duyệt chưa hỗ trợ nhận diện giọng nói tiếng Việt.";
    default:
      return "Không thể nhận diện giọng nói lúc này. Vui lòng thử lại.";
  }
}

function combineBaseAndSpoken(baseText, spokenText) {
  const base = String(baseText || "").trimEnd();
  const spoken = String(spokenText || "").trim();
  if (!base) return spoken;
  if (!spoken) return base;
  return `${base} ${spoken}`;
}

/**
 * Hook nhập liệu bằng giọng nói dùng Web Speech API (SpeechRecognition).
 * - Ghi nhận giọng nói liên tục (interim + final) và cập nhật trực tiếp vào input.
 * - Khi người dùng dừng nói đủ `silenceMs` (mặc định 3 giây) sau khi đã có nội dung nói,
 *   tự động dừng ghi âm và gọi `onAutoSubmit(finalText)` để triển khai yêu cầu.
 */
export function useVoiceInput({
  lang = "vi-VN",
  silenceMs = DEFAULT_SILENCE_MS,
  onTranscript,
  onAutoSubmit,
} = {}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [hasSpeech, setHasSpeech] = useState(false);
  const [silenceSecondsLeft, setSilenceSecondsLeft] = useState(null);
  const [error, setError] = useState("");

  const recognitionRef = useRef(null);
  const silenceTimeoutRef = useRef(null);
  const countdownIntervalRef = useRef(null);

  const baseTextRef = useRef("");
  const latestCombinedRef = useRef("");
  const hasSpeechRef = useRef(false);
  const manualStopRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const listeningRef = useRef(false);

  const onTranscriptRef = useRef(onTranscript);
  const onAutoSubmitRef = useRef(onAutoSubmit);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onAutoSubmitRef.current = onAutoSubmit;
  }, [onTranscript, onAutoSubmit]);

  // Kiểm tra hỗ trợ trình duyệt sau khi mount để tránh lỗi SSR hydration mismatch
  useEffect(() => {
    let alive = true;
    const isSupported = Boolean(getSpeechRecognitionCtor());
    if (isSupported) {
      queueMicrotask(() => {
        if (alive) setSupported(true);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (silenceTimeoutRef.current != null) {
      window.clearTimeout(silenceTimeoutRef.current);
      silenceTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current != null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const teardownRecognition = useCallback((abort = false) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    rec.onspeechstart = null;
    try {
      if (abort) {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      // Bỏ qua nếu recognition đã dừng trước đó
    }
  }, []);

  const finishListeningState = useCallback(() => {
    clearTimers();
    listeningRef.current = false;
    hasSpeechRef.current = false;
    setListening(false);
    setHasSpeech(false);
    setSilenceSecondsLeft(null);
  }, [clearTimers]);

  const triggerAutoSubmit = useCallback(() => {
    if (autoSubmittedRef.current || manualStopRef.current) return;
    autoSubmittedRef.current = true;
    const finalPayload = String(latestCombinedRef.current || "").trim();
    teardownRecognition(false);
    finishListeningState();
    if (finalPayload) {
      onAutoSubmitRef.current?.(finalPayload);
    }
  }, [finishListeningState, teardownRecognition]);

  const scheduleSilenceAutoSubmit = useCallback(() => {
    clearTimers();
    const duration = Math.max(500, Number(silenceMs) || DEFAULT_SILENCE_MS);
    const deadline = Date.now() + duration;
    setSilenceSecondsLeft(Math.ceil(duration / 1000));

    countdownIntervalRef.current = window.setInterval(() => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        setSilenceSecondsLeft(1);
        return;
      }
      setSilenceSecondsLeft(Math.max(1, Math.ceil(remaining / 1000)));
    }, COUNTDOWN_TICK_MS);

    silenceTimeoutRef.current = window.setTimeout(() => {
      triggerAutoSubmit();
    }, duration);
  }, [clearTimers, silenceMs, triggerAutoSubmit]);

  /** Dừng nghe nhưng giữ nguyên nội dung đã chuyển thành chữ (không tự gửi). */
  const stop = useCallback(() => {
    manualStopRef.current = true;
    teardownRecognition(false);
    finishListeningState();
  }, [finishListeningState, teardownRecognition]);

  /** Hủy phiên nghe và khôi phục lại nội dung ô nhập trước khi bật micro. */
  const cancel = useCallback(() => {
    manualStopRef.current = true;
    const restored = baseTextRef.current;
    teardownRecognition(true);
    finishListeningState();
    setError("");
    onTranscriptRef.current?.(restored);
  }, [finishListeningState, teardownRecognition]);

  /** Dừng nghe và triển khai ngay nội dung vừa nói mà không cần chờ hết 3 giây. */
  const submitNow = useCallback(() => {
    if (!listeningRef.current && !hasSpeechRef.current) return;
    triggerAutoSubmit();
  }, [triggerAutoSubmit]);

  const clearError = useCallback(() => {
    setError("");
  }, []);

  /** Bắt đầu nghe giọng nói, ghép nối sau `initialText` (nếu có). */
  const start = useCallback((initialText = "") => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError("Trình duyệt hiện tại chưa hỗ trợ nhập bằng giọng nói. Hãy dùng Chrome hoặc Edge.");
      return false;
    }

    // Dừng phiên cũ nếu đang chạy
    manualStopRef.current = true;
    teardownRecognition(true);
    clearTimers();

    baseTextRef.current = String(initialText || "").trimEnd();
    latestCombinedRef.current = baseTextRef.current;
    hasSpeechRef.current = false;
    manualStopRef.current = false;
    autoSubmittedRef.current = false;
    listeningRef.current = true;

    setError("");
    setHasSpeech(false);
    setSilenceSecondsLeft(null);
    setListening(true);

    try {
      const recognition = new Ctor();
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onspeechstart = () => {
        if (manualStopRef.current || autoSubmittedRef.current) return;
        if (hasSpeechRef.current) {
          scheduleSilenceAutoSubmit();
        }
      };

      recognition.onresult = (event) => {
        if (manualStopRef.current || autoSubmittedRef.current) return;
        const parts = [];
        const results = event?.results;
        if (results) {
          for (let i = 0; i < results.length; i += 1) {
            const transcript = String(results[i]?.[0]?.transcript || "").trim();
            if (transcript) parts.push(transcript);
          }
        }

        const spoken = parts.join(" ").replace(/\s+/g, " ").trim();
        const combined = combineBaseAndSpoken(baseTextRef.current, spoken);
        latestCombinedRef.current = combined;
        onTranscriptRef.current?.(combined);

        if (spoken.length > 0) {
          hasSpeechRef.current = true;
          setHasSpeech(true);
          scheduleSilenceAutoSubmit();
        }
      };

      recognition.onerror = (event) => {
        if (manualStopRef.current || autoSubmittedRef.current) return;
        const code = event?.error || "";
        if (code === "aborted") return;
        // Nếu đã nghe được nội dung mà trình duyệt báo no-speech khi im lặng, giữ nguyên bộ đếm 3 giây để tự gửi
        if (code === "no-speech" && hasSpeechRef.current) return;
        manualStopRef.current = true;
        teardownRecognition(true);
        finishListeningState();
        setError(mapSpeechErrorToVietnamese(code));
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (manualStopRef.current || autoSubmittedRef.current) {
          finishListeningState();
          return;
        }
        // Nếu trình duyệt tự ngắt sau khi đã nhận dạng được lời nói và bộ đếm 3 giây đang chạy,
        // giữ trạng thái chờ bộ đếm 3 giây hoàn tất để tự triển khai.
        if (hasSpeechRef.current && silenceTimeoutRef.current != null) {
          return;
        }
        finishListeningState();
      };

      recognitionRef.current = recognition;
      recognition.start();
      return true;
    } catch {
      teardownRecognition(true);
      finishListeningState();
      setError("Không thể khởi động micro. Vui lòng kiểm tra quyền truy cập và thử lại.");
      return false;
    }
  }, [clearTimers, finishListeningState, lang, scheduleSilenceAutoSubmit, teardownRecognition]);

  // Dọn dẹp khi component unmount
  useEffect(() => () => {
    manualStopRef.current = true;
    teardownRecognition(true);
    clearTimers();
  }, [clearTimers, teardownRecognition]);

  return {
    supported,
    listening,
    hasSpeech,
    silenceSecondsLeft,
    error,
    start,
    stop,
    cancel,
    submitNow,
    clearError,
  };
}
