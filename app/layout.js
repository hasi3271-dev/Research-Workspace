import "./globals.css";
export const metadata = {
  title: "Research Workspace",
  icons: { apple: "/app-icons/research-180.png" },
  appleWebApp: { capable: true, title: "Research" },
  description: "Research productivity workspace for projects, papers, notes, experiences, job search and AI workflows."
};
// 폰 화면 설정: 상단 바 색을 페이지 바탕색과 맞추고,
// viewportFit "cover"로 아이폰 홈 표시줄 영역(safe-area)까지 그린 뒤 CSS의 env(safe-area-inset-*)로 여백을 준다.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f6f5f2"
};
export default function RootLayout({children}) {
  return <html lang="ko">
    <body>{children}</body>
  </html>;
}
