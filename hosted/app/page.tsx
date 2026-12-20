import Suite from "@/finance/suite";
export const dynamic = "force-dynamic";
export default function Home() {
  return <Suite currency="CAD" start="2027-01" />;
}
