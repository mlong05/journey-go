import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useVoiceInput } from "./useVoiceInput";

function createMockSpeechRecognitionClass() {
  const instances = [];

  class MockSpeechRecognition {
    constructor() {
      this.lang = "";
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.stopped = false;
      this.aborted = false;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.onspeechstart = null;
      instances.push(this);
    }

    start() {
      this.started = true;
    }

    stop() {
      this.stopped = true;
      this.onend?.();
    }

    abort() {
      this.aborted = true;
      this.onend?.();
    }

    emitResult(segments) {
      const results = segments.map((seg) => {
        const entry = [{ transcript: seg.transcript }];
        entry.isFinal = Boolean(seg.isFinal);
        return entry;
      });
      this.onresult?.({ results });
    }

    emitError(code) {
      this.onerror?.({ error: code });
    }
  }

  return { MockSpeechRecognition, instances };
}

describe("useVoiceInput", () => {
  const originalSR = window.SpeechRecognition;
  const originalWebkitSR = window.webkitSpeechRecognition;

  beforeEach(() => {
    vi.useFakeTimers();
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalSR) window.SpeechRecognition = originalSR;
    else delete window.SpeechRecognition;
    if (originalWebkitSR) window.webkitSpeechRecognition = originalWebkitSR;
    else delete window.webkitSpeechRecognition;
  });

  it("chuyển giọng nói thành chữ và tự động triển khai sau đúng 3 giây im lặng", async () => {
    const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
    window.SpeechRecognition = MockSpeechRecognition;

    const onTranscript = vi.fn();
    const onAutoSubmit = vi.fn();

    const { result } = renderHook(() =>
      useVoiceInput({ lang: "vi-VN", silenceMs: 3000, onTranscript, onAutoSubmit }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.supported).toBe(true);

    act(() => {
      result.current.start("");
    });
    expect(result.current.listening).toBe(true);
    expect(instances).toHaveLength(1);
    expect(instances[0].lang).toBe("vi-VN");

    act(() => {
      instances[0].emitResult([{ transcript: "Tạo tour Đà Nẵng 2 ngày 1 đêm", isFinal: true }]);
    });

    expect(onTranscript).toHaveBeenLastCalledWith("Tạo tour Đà Nẵng 2 ngày 1 đêm");
    expect(result.current.hasSpeech).toBe(true);
    expect(result.current.silenceSecondsLeft).toBe(3);

    // Chưa đủ 3 giây -> chưa gửi
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(result.current.silenceSecondsLeft).toBe(1);

    // Đủ 3 giây -> tự động dừng và triển khai
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit).toHaveBeenCalledWith("Tạo tour Đà Nẵng 2 ngày 1 đêm");
    expect(result.current.listening).toBe(false);
    expect(result.current.silenceSecondsLeft).toBeNull();
  });

  it("nói tiếp trước khi hết 3 giây sẽ reset bộ đếm và gộp đủ nội dung trước khi gửi", async () => {
    const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
    window.webkitSpeechRecognition = MockSpeechRecognition;

    const onTranscript = vi.fn();
    const onAutoSubmit = vi.fn();

    const { result } = renderHook(() =>
      useVoiceInput({ silenceMs: 3000, onTranscript, onAutoSubmit }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.start("Gợi ý");
    });

    act(() => {
      instances[0].emitResult([{ transcript: "tour Huế", isFinal: true }]);
    });
    expect(onTranscript).toHaveBeenLastCalledWith("Gợi ý tour Huế");

    // Chờ 2 giây rồi nói tiếp -> phải reset bộ đếm 3 giây
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    act(() => {
      instances[0].emitResult([
        { transcript: "tour Huế", isFinal: true },
        { transcript: "ẩm thực cung đình", isFinal: true },
      ]);
    });
    expect(onTranscript).toHaveBeenLastCalledWith("Gợi ý tour Huế ẩm thực cung đình");

    // Sau thêm 2 giây nữa (tổng 4s từ câu đầu, 2s từ câu sau) -> vẫn chưa gửi
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onAutoSubmit).not.toHaveBeenCalled();

    // Sau đủ 3 giây kể từ câu nói cuối -> tự gửi
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit).toHaveBeenCalledWith("Gợi ý tour Huế ẩm thực cung đình");
  });

  it("bấm dừng (stop) giữ nguyên chữ và không tự gửi; bấm hủy (cancel) khôi phục chữ ban đầu", async () => {
    const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
    window.SpeechRecognition = MockSpeechRecognition;

    const onTranscript = vi.fn();
    const onAutoSubmit = vi.fn();

    const { result } = renderHook(() =>
      useVoiceInput({ silenceMs: 3000, onTranscript, onAutoSubmit }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    // Test stop()
    act(() => {
      result.current.start("Ban đầu");
      instances[0].emitResult([{ transcript: "thêm mới", isFinal: true }]);
    });
    act(() => {
      result.current.stop();
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(onTranscript).toHaveBeenLastCalledWith("Ban đầu thêm mới");

    // Test cancel()
    act(() => {
      result.current.start("Giữ nguyên");
      instances[1].emitResult([{ transcript: "bỏ phần này", isFinal: false }]);
    });
    act(() => {
      result.current.cancel();
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(onTranscript).toHaveBeenLastCalledWith("Giữ nguyên");
  });

  it("submitNow gửi ngay lập tức không cần đợi đủ 3 giây", async () => {
    const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
    window.SpeechRecognition = MockSpeechRecognition;

    const onAutoSubmit = vi.fn();
    const { result } = renderHook(() => useVoiceInput({ silenceMs: 3000, onAutoSubmit }));
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.start("");
      instances[0].emitResult([{ transcript: "Tạo tour Hội An", isFinal: true }]);
    });
    act(() => {
      result.current.submitNow();
    });

    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit).toHaveBeenCalledWith("Tạo tour Hội An");
    expect(result.current.listening).toBe(false);
  });

  it("báo lỗi tiếng Việt rõ ràng khi bị từ chối quyền micro hoặc trình duyệt không hỗ trợ", async () => {
    const onAutoSubmit = vi.fn();
    const { result, unmount } = renderHook(() => useVoiceInput({ onAutoSubmit }));

    // Trình duyệt không hỗ trợ
    act(() => {
      const ok = result.current.start("");
      expect(ok).toBe(false);
    });
    expect(result.current.error).toMatch(/chưa hỗ trợ/i);
    unmount();

    // Bị từ chối quyền micro
    const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
    window.SpeechRecognition = MockSpeechRecognition;
    const hook2 = renderHook(() => useVoiceInput({ onAutoSubmit }));
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      hook2.result.current.start("");
    });
    act(() => {
      instances[0].emitError("not-allowed");
    });
    expect(hook2.result.current.listening).toBe(false);
    expect(hook2.result.current.error).toMatch(/quyền micro/i);
    expect(onAutoSubmit).not.toHaveBeenCalled();
  });
});
