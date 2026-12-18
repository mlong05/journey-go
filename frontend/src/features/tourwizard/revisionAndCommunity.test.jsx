import React, { useRef, useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/community/10",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

vi.mock("@/features/tourist/components/TouristShell", () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock("@/features/tourist/components/Breadcrumbs", () => ({
  default: () => <nav />,
}));

vi.mock("@/features/tourist/components/CommunityReportDialog", () => ({
  default: () => null,
}));

vi.mock("@/features/tourist/components/CommunitySidebar", () => ({
  GuidelinesCard: () => null,
}));

vi.mock("@/features/tourist/services/touristService", () => ({
  touristService: {
    communityPost: vi.fn(),
    communityComments: vi.fn(),
    addCommunityComment: vi.fn(),
    reactCommunityPost: vi.fn(),
    deleteCommunityComment: vi.fn(),
    reportCommunityPost: vi.fn(),
    reportCommunityComment: vi.fn(),
  },
}));

vi.mock("@/features/tourreview/services/tourReviewService", () => ({
  tourReviewService: {
    detail: vi.fn(),
    history: vi.fn(),
    approve: vi.fn(),
    requestChanges: vi.fn(),
    reject: vi.fn(),
  },
}));

vi.mock("@/features/tourwizard/components/TourContentView", () => ({
  default: ({ Block }) => (
    <div>
      <Block anchor={{ step: "BASIC_INFO", field: "title" }} label="Tên tour">
        <p>Tour mẫu kiểm duyệt</p>
      </Block>
    </div>
  ),
}));

vi.mock("@/features/tourreview/components/CustomerPreview", () => ({
  default: () => null,
}));

import TourStatusBanner from "./components/TourStatusBanner";
import { RevisionNoteBanner, useRevisionJump } from "./components/RevisionHighlight";
import { useAuthSession } from "@/hooks";
import CommunityPostScreen from "@/features/tourist/components/CommunityPostScreen";
import { touristService } from "@/features/tourist/services/touristService";
import TourReviewScreen from "@/features/tourreview/components/TourReviewScreen";
import { tourReviewService } from "@/features/tourreview/services/tourReviewService";

vi.mock("@/hooks", async () => {
  const actual = await vi.importActual("@/hooks");
  return {
    ...actual,
    useAuthSession: vi.fn(),
  };
});

function JumpHarness() {
  const containerRef = useRef(null);
  const [target, setTarget] = useState(null);
  useRevisionJump(containerRef, target);

  return (
    <div ref={containerRef}>
      <button
        type="button"
        onClick={() => setTarget({ field: "title", nonce: 1 })}
      >
        Nhảy tới mục lỗi
      </button>
      <div data-review-field="title" data-testid="target-block">
        <RevisionNoteBanner notes={[{ id: 1, field: "title", note: "Sửa lại tên tour" }]} />
        Nội dung tên tour
      </div>
    </div>
  );
}

describe("Revision jump, Provider community comment, and Moderator flag button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("TourStatusBanner không còn hiển thị hộp CHANGES_REQUESTED và useRevisionJump tô tối tạm thời rồi tắt", () => {
    const { container } = render(
      <TourStatusBanner
        tour={{
          status: "CHANGES_REQUESTED",
          stops: [{ id: 88, name: "Chùa Cầu" }],
          latestReview: {
            notes: [{ id: 5, step: "STOPS", stopId: 88, field: "culturalContent", note: "Bổ sung nguồn lịch sử" }],
          },
        }}
        busy={false}
        onDuplicate={vi.fn()}
      />,
    );

    expect(container.firstChild).toBeNull();
    expect(screen.queryByText(/Kiểm duyệt viên yêu cầu chỉnh sửa/i)).not.toBeInTheDocument();

    vi.useFakeTimers();
    render(<JumpHarness />);
    expect(screen.getByText("Sửa lại tên tour")).toBeInTheDocument();

    act(() => {
      screen.getByRole("button", { name: "Nhảy tới mục lỗi" }).click();
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });

    const block = screen.getByTestId("target-block");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(block.classList.contains("jg-revision-flash")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1950);
    });
    expect(block.classList.contains("jg-revision-flash")).toBe(false);
    vi.useRealTimers();
  });

  it("tài khoản CONTENT_PROVIDER có thể xem ô bình luận và gửi bình luận bài cộng đồng", async () => {
    useAuthSession.mockReturnValue({
      token: "provider-jwt",
      role: "CONTENT_PROVIDER",
      user: { id: 99, fullName: "Đối tác Tràng An", role: "CONTENT_PROVIDER" },
    });
    touristService.communityPost.mockResolvedValue({
      id: 10,
      title: "Kinh nghiệm đi Tràng An",
      content: "Nội dung bài viết",
      authorId: 5,
      authorName: "Du khách A",
      likesCount: 2,
      commentsCount: 0,
      createdAt: "2026-12-16T08:00:00Z",
    });
    touristService.communityComments.mockResolvedValue([]);
    touristService.addCommunityComment.mockResolvedValue({
      id: 501,
      authorId: 99,
      authorName: "Đối tác Tràng An",
      content: "Cảm ơn bạn đã ghé thăm!",
      createdAt: "2026-12-16T09:00:00Z",
    });

    const user = userEvent.setup();
    render(<CommunityPostScreen postId={10} />);

    const input = await screen.findByLabelText(/Viết bình luận|comment/i);
    await user.type(input, "Cảm ơn bạn đã ghé thăm!");
    await user.click(screen.getByRole("button", { name: /Gửi bình luận|send/i }));

    await waitFor(() => {
      expect(touristService.addCommunityComment).toHaveBeenCalledWith(10, "Cảm ơn bạn đã ghé thăm!", {
        parentCommentId: null,
        replyToAuthorName: null,
      });
    });
    expect(await screen.findByText("Cảm ơn bạn đã ghé thăm!")).toBeInTheDocument();
  });

  it("Moderator chỉ thấy nút 'Gửi yêu cầu sửa đổi' sau khi bấm vào lá cờ gắn ghi chú", async () => {
    tourReviewService.detail.mockResolvedValue({
      tourId: 77,
      title: "Tour Phố Cổ",
      status: "PENDING_REVIEW",
      stops: [],
    });
    tourReviewService.history.mockResolvedValue({ history: [] });

    const user = userEvent.setup();
    render(<TourReviewScreen tourId={77} />);

    await waitFor(() => {
      expect(screen.getByText("Tour Phố Cổ")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /Gửi yêu cầu sửa đổi/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Đạt tất cả/i }));
    expect(screen.getByText(/Đạt 5\/5/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Gắn cờ \/ ghi chú cho: Tên tour/i }));
    expect(screen.getByText(/Đạt 0\/5/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gửi yêu cầu sửa đổi/i })).toBeInTheDocument();

    // Đóng khung ghi chú khi chưa lưu ghi chú nào -> nút lại ẩn đi
    await user.click(screen.getByRole("button", { name: /^Hủy$/i }));
    expect(screen.queryByRole("button", { name: /Gửi yêu cầu sửa đổi/i })).not.toBeInTheDocument();
  });
});
