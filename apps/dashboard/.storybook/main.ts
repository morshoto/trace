import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  framework: "@storybook/react-vite",
  stories: ["../src/pages/**/*.stories.tsx", "../src/theme.stories.tsx"],
  addons: ["@storybook/addon-docs"],
  core: {
    disableTelemetry: true,
    disableProjectJson: true,
    disableWhatsNewNotifications: true,
    enableCrashReports: false,
  },
};
export default config;
