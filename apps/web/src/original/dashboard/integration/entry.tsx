"use client";
import dynamic from "next/dynamic";
const Dashboard = dynamic(() => import("./workspace"), {
  ssr: false,
  loading: () => (
    <p
      style={{
        color: "#151e33",
        background: "#f4f6fa",
        padding: 30,
        minHeight: "100vh",
      }}
    >
      Loading MyFinance…
    </p>
  ),
});
export default Dashboard;
