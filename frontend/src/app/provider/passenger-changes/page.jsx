import ProviderPassengerChangeRequests from "@/features/booking/components/ProviderPassengerChangeRequests";

export const metadata = {
  title: "Xét duyệt đổi hành khách | Đối tác JourneyGo",
  description: "Duyệt hoặc từ chối yêu cầu đổi hành khách do khách gửi cho các tour của bạn",
};

export default function ProviderPassengerChangesPage() {
  return <ProviderPassengerChangeRequests />;
}
