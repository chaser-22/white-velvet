import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "https://white-velvet.se/sitemap.xml",
  };
}

// Lets the Loopia build write this to a file.
export const dynamic = "force-static";
