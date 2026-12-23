import Link from "next/link";
import Demo from "@/finance/demo";
import "./demo.css";

export default function DemoPage() {
  return (
    <Demo>
      <Link href="/" prefetch={false}>
        Open private workspace
      </Link>
    </Demo>
  );
}
