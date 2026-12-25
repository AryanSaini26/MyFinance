import { mode } from "@chakra-ui/theme-tools";
export const globalStyles = {
  colors: {
    brand: {
      100: "#dbf7ed",
      200: "#08674f",
      300: "#08674f",
      400: "#08785b",
      500: "#08674f",
      600: "#06533e",
      700: "#093e33",
      800: "#123a32",
      900: "#14332d",
    },
    brandScheme: {
      100: "#dbf7ed",
      200: "#79e2bb",
      300: "#93e9cb",
      400: "#08785b",
      500: "#08674f",
      600: "#06533e",
      700: "#093e33",
      800: "#123a32",
      900: "#093e33",
    },
    brandTabs: {
      100: "#dbf7ed",
      200: "#08674f",
      300: "#08674f",
      400: "#08674f",
      500: "#08674f",
      600: "#06533e",
      700: "#093e33",
      800: "#123a32",
      900: "#093e33",
    },
    secondaryGray: {
      100: "#E0E5F2",
      200: "#E1E9F8",
      300: "#F4F7FE",
      400: "#E9EDF7",
      500: "#a2b6b1",
      600: "#A7B7C2",
      700: "#70938b",
      800: "#70938b",
      900: "#172925",
    },
    red: {
      100: "#FEEFEE",
      500: "#EE5D50",
      600: "#E31A1A",
    },
    blue: {
      50: "#EFF4FB",
      500: "#3965FF",
    },
    orange: {
      100: "#FFF6DA",
      500: "#FFB547",
    },
    green: {
      100: "#E6FAF5",
      500: "#01B574",
    },
    navy: {
      50: "#d0dcfb",
      100: "#aac0fe",
      200: "#a3b9f8",
      300: "#728fea",
      400: "#3652ba",
      500: "#1b3bbb",
      600: "#354943",
      700: "#1D2A33",
      800: "#141D24",
      900: "#0D1318",
    },
    gray: {
      100: "#FAFCFE",
    },
  },
  styles: {
    global: (props) => ({
      body: {
        bg: mode("secondaryGray.300", "navy.900")(props),
        fontFamily: "Geist, system-ui, sans-serif",
        letterSpacing: "-0.01em",
      },
      input: {
        color: mode("gray.700", "white")(props),
      },
      html: {
        fontFamily: "Geist, system-ui, sans-serif",
      },
    }),
  },
};
