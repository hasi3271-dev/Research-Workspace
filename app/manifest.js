export default function manifest() {
  return {
    id: "/",
    name: "Research Workspace",
    short_name: "Research",
    lang: "ko",
    start_url: "/?view=mobile",
    scope: "/",
    display: "standalone",
    background_color: "#f6f5f2",
    theme_color: "#f6f5f2",
    icons: [192, 512].map(size => ({
      src: `/app-icons/research-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any"
    }))
  };
}
