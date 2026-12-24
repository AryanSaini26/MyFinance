import React from "react";
import { Flex, Link } from "@chakra-ui/react";
import { HSeparator } from "@/original/dashboard/components/separator/Separator";
export function SidebarBrand() {
  return (
    <Flex align="center" direction="column">
      <Link href="/dashboard" aria-label="MyFinance home" my="32px">
        <span className="sandbox-brand">
          <img src="/favicon.svg" width="32" height="32" alt="" />
          MyFinance
        </span>
      </Link>
      <HSeparator />
    </Flex>
  );
}
export default SidebarBrand;
