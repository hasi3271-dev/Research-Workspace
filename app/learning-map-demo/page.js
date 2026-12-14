import LearningMap from '../learning-map';

export const metadata = {title:'학습 지도 체험 | Research Workspace'};

export default function LearningMapDemoPage() {
  return <main className="lm-demo-page"><div className="lm-demo-brand"><a href="/">R <span>Research Workspace</span></a><span>학습 지도 미리보기</span></div><LearningMap demo /></main>;
}
