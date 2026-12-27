import { Suspense } from "react";
import ModeratorPartnersClient from "./ModeratorPartnersClient";

export default function ModeratorPartnersPage() {
  return (
    <Suspense fallback={null}>
      <ModeratorPartnersClient />
    </Suspense>
  );
}
