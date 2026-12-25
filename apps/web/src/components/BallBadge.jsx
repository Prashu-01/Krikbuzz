export function formatBallMarker(ball) {
  if (ball.wicket) return { label: 'W', variant: 'wicket', aria: 'Wicket' };
  if (ball.extraType === 'wide' || (!ball.legal && ball.extras > 0 && ball.batterRuns === 0)) {
    return {
      label: ball.totalRuns > 1 ? `WD+${ball.totalRuns - 1}` : 'WD',
      variant: 'extra',
      aria: `Wide, ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`,
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      label: ball.totalRuns > 1 ? `NB+${ball.totalRuns - 1}` : 'NB',
      variant: 'extra',
      aria: `No ball, ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`,
    };
  }
  if (ball.extraType === 'leg_bye') {
    return { label: `${ball.extras}lb`, variant: 'extra', aria: `${ball.extras} leg bye` };
  }
  if (ball.extraType === 'bye') {
    return { label: `${ball.extras}b`, variant: 'extra', aria: `${ball.extras} bye` };
  }
  if (ball.batterRuns === 6) return { label: '6', variant: 'six', aria: 'Six runs' };
  if (ball.batterRuns === 4) return { label: '4', variant: 'four', aria: 'Four runs' };
  return {
    label: String(ball.totalRuns ?? 0),
    variant: 'normal',
    aria: `${ball.totalRuns ?? 0} runs`,
  };
}

export function BallBadge({ ball }) {
  const { label, variant, aria } = formatBallMarker(ball);
  const cls = variant === 'normal' ? 'ball-badge' : `ball-badge ball-badge--${variant}`;
  return (
    <span className={cls} aria-label={aria} title={aria}>
      {label}
    </span>
  );
}
