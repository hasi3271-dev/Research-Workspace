import Workspace from "../page";

export const metadata = { title: "카드 작성 미리보기", robots: { index: false, follow: false } };

export default function CardPreview() {
  return <Workspace cardPreview/>;
}
