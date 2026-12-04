interface ConfidenceBadgeProps {
  score?: number | null;
  label?: 'high' | 'medium' | 'low' | null;
}

export function ConfidenceBadge({ score, label }: ConfidenceBadgeProps) {
  if (score == null) return null;
  const level = label ?? (score >= 0.75 ? 'high' : score >= 0.5 ? 'medium' : 'low');
  return <span className="confidence-badge" data-level={level}>Confidence {Math.round(score * 100)}% ({level})</span>;
}
