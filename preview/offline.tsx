import { createRoot } from "react-dom/client";
import Suite from "../apps/web/src/original/dashboard/integration/suite";
createRoot(document.querySelector("main")!).render(
  <Suite
    currency="CAD"
    start="2027-01"
    offline={[
      {
        id: "0",
        name: "Travel",
        target: "4800",
        saved: "1200",
        due_month: "2027-08",
      },
      {
        id: "1",
        name: "Home deposit",
        target: "50000",
        saved: "15000",
        due_month: "2031-12",
      },
    ]}
  />,
);
