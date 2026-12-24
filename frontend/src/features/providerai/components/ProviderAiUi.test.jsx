import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { ProviderAiProvider, useProviderAi } from "../context/ProviderAiContext";
import ProviderAiFloatingWidget from "./ProviderAiFloatingWidget";
import ProviderAiSettingsScreen from "./ProviderAiSettingsScreen";

const pushMock = vi.fn();
let pathnameMock = "/provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, prefetch: vi.fn() }),
  usePathname: () => pathnameMock,
}));

vi.mock("@/components/ui/ConfirmDialog", () => ({
  useConfirm: () => ({
    confirm: vi.fn().mockResolvedValue(true),
    confirmDialog: null,
  }),
}));

describe("providerai — UI components", () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    pathnameMock = "/provider";
  });

  it("lưu Gemini API Key vào localStorage từ trang Cấu hình AI", async () => {
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiSettingsScreen />
      </ProviderAiProvider>,
    );

    const input = await screen.findByLabelText(/Google Gemini API Key/i);
    fireEvent.change(input, { target: { value: "AIzaSy-test-key-77" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu cấu hình/i }));

    await waitFor(() => {
      const raw = window.localStorage.getItem("jg_provider_ai_config_v1_77");
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw).apiKey).toBe("AIzaSy-test-key-77");
    });
    expect(screen.getByText(/Đã cấu hình API Key/i)).toBeInTheDocument();
  });

  it("bấm nút Trợ lý Đối tác thì mở thẳng khung chat mà không qua menu gợi ý", async () => {
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    expect(fab).toHaveTextContent("Trợ lý AI");
    fireEvent.click(fab);

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: /Trợ lý AI Đối tác/i })).toBeInTheDocument();
  });

  it("đang trong chi tiết tour: chat yêu cầu tạo tour mới thì hiện thẻ xác nhận thay vì trả lời suông", async () => {
    pathnameMock = "/provider/tours/865/edit";
    const activeTour = {
      tourId: 865,
      title: "Hành trình di sản Cố đô và tinh hoa nghề nghiệp Tràng An",
      status: "DRAFT",
      stops: [],
      itinerary: [],
    };
    function OpenTour() {
      const ai = useProviderAi();
      React.useEffect(() => {
        ai.registerActiveTour(activeTour, "BASIC_INFO", null);
      }, []); // eslint-disable-line react-hooks/exhaustive-deps
      return null;
    }

    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <OpenTour />
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);

    const textarea = await screen.findByPlaceholderText(/Nhập câu hỏi hoặc yêu cầu góp ý nội dung tour/i);
    fireEvent.change(textarea, { target: { value: "tạo thêm tour đi Nghệ An 2 ngày 1 đêm" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi cho AI/i }));

    expect(await screen.findByRole("button", { name: /Tạo bản nháp tour ngay/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tạo bản nháp tour ngay/i }));

    // Sau khi xác nhận: mở phiên chat mới (không còn tin nhắn cũ của phiên trước)
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Tạo bản nháp tour ngay/i })).not.toBeInTheDocument();
    });
  });

  describe("nhập liệu bằng giọng nói trong Provider AI", () => {
    const originalSR = window.SpeechRecognition;

    afterEach(() => {
      vi.useRealTimers();
      if (originalSR) window.SpeechRecognition = originalSR;
      else delete window.SpeechRecognition;
    });

    it("nói vào micro sẽ điền chữ vào ô chat và tự động triển khai sau 3 giây dừng nói", async () => {
      const instances = [];
      class MockSpeechRecognition {
        constructor() {
          this.onresult = null;
          this.onerror = null;
          this.onend = null;
          instances.push(this);
        }
        start() {}
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      window.SpeechRecognition = MockSpeechRecognition;

      pathnameMock = "/provider/tours/865/edit";
      const activeTour = {
        tourId: 865,
        title: "Hành trình di sản Cố đô Tràng An",
        status: "DRAFT",
        stops: [],
        itinerary: [],
      };
      function OpenTour() {
        const ai = useProviderAi();
        React.useEffect(() => {
          ai.registerActiveTour(activeTour, "BASIC_INFO", null);
        }, []); // eslint-disable-line react-hooks/exhaustive-deps
        return null;
      }

      render(
        <ProviderAiProvider userId={77} userName="Đối tác A">
          <OpenTour />
          <ProviderAiFloatingWidget />
        </ProviderAiProvider>,
      );

      fireEvent.click(await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i }));

      vi.useFakeTimers();
      fireEvent.click(screen.getByRole("button", { name: /Nhập bằng giọng nói/i }));
      expect(instances).toHaveLength(1);
      expect(screen.getByText(/Đang nghe… hãy nói yêu cầu của bạn/i)).toBeInTheDocument();

      act(() => {
        const entry = [{ transcript: "tạo thêm tour đi Nghệ An 2 ngày 1 đêm" }];
        entry.isFinal = true;
        instances[0].onresult?.({ results: [entry] });
      });

      const textarea = screen.getByRole("textbox");
      expect(textarea).toHaveValue("tạo thêm tour đi Nghệ An 2 ngày 1 đêm");
      expect(screen.getByText(/tự triển khai sau 3s/i)).toBeInTheDocument();

      // Sau 3 giây im lặng -> tự động gửi và hiện thẻ xác nhận tạo tour
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });

      expect(screen.getByRole("button", { name: /Tạo bản nháp tour ngay/i })).toBeInTheDocument();
      expect(textarea).toHaveValue("");
    });
  });
});
