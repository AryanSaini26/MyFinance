import { Box } from "@chakra-ui/react";

export default function Card({ children, className = "", ...props }) {
  return (
    <Box
      className={"mf-panel " + className}
      display="flex"
      flexDirection="column"
      minW="0"
      p={{ base: "16px", md: "24px" }}
      {...props}
    >
      {children}
    </Box>
  );
}
