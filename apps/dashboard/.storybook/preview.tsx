import {
  Controls,
  Description,
  Primary,
  Stories,
  Title,
} from "@storybook/addon-docs/blocks";
import type { Preview } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { PageFrame } from "../src/shell.js";
import { ExportContext } from "../src/export-context.js";
import { SkillContext } from "../src/skills.js";
import { ThemePicker } from "../src/theme.js";
import { ReviewContext } from "../src/timeline.js";

const openSkills = fn();
const openStudio = fn();
const openReview = fn();
const preview: Preview = {
  globalTypes: {
    locale: {
      description: "Trace language",
      toolbar: { icon: "globe", items: ["en", "ja"], dynamicTitle: true },
    },
    theme: {
      description: "Trace theme",
      toolbar: {
        icon: "paintbrush",
        items: ["light", "dark"],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: "en", theme: "light" },
  parameters: {
    layout: "fullscreen",
    backgrounds: { disable: true },
    controls: { expanded: true },
    docs: {
      page: () => (
        <>
          <Title />
          <Description />
          <Primary />
          <Controls />
          <Stories />
        </>
      ),
    },
    viewport: {
      options: {
        phone: {
          name: "Phone",
          styles: { width: "360px", height: "800px" },
          type: "mobile",
        },
        laptop: {
          name: "Laptop",
          styles: { width: "1280px", height: "840px" },
          type: "desktop",
        },
        wide: {
          name: "Wide desktop",
          styles: { width: "2326px", height: "1300px" },
          type: "desktop",
        },
      },
    },
  },
  decorators: [
    (Story, { globals, parameters }) => {
      const theme = globals.theme === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.route = parameters.route;
      if (parameters.route === "presentation") {
        document.documentElement.lang = globals.locale === "ja" ? "ja" : "en";
        return <Story />;
      }
      return (
        <PageFrame
          previewLocale={globals.locale === "ja" ? "ja" : "en"}
          current={parameters.route}
          local={parameters.local === true}
          settings={<ThemePicker key={theme} />}
        >
          <ReviewContext.Provider
            value={parameters.local === true ? openReview : undefined}
          >
            <SkillContext.Provider
              value={parameters.local === true ? openSkills : undefined}
            >
              <ExportContext.Provider
                value={parameters.local === true ? openStudio : undefined}
              >
                <Story />
              </ExportContext.Provider>
            </SkillContext.Provider>
          </ReviewContext.Provider>
        </PageFrame>
      );
    },
  ],
};
export default preview;
