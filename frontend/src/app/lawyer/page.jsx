import { Suspense } from "react";
import LawyerPartnersClient from "./LawyerPartnersClient";

export default function LawyerPage() {
  return (
    <Suspense fallback={null}>
      <LawyerPartnersClient />
    </Suspense>
  );
}
