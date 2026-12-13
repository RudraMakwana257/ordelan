import type { MetadataRoute } from "next";
import { pilotRobotsRules } from "./pilot-public-content";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: pilotRobotsRules(),
  };
}
