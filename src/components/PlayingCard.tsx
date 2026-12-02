interface PlayingCardProps {
  card?: string;
  compact?: boolean;
}

const suits: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const ranks: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };

export function PlayingCard({ card, compact = false }: PlayingCardProps) {
  if (!card) return <div className={`playing-card card-slot ${compact ? 'compact' : ''}`} aria-hidden="true" />;
  if (card === 'XX') {
    return <div className={`playing-card card-back ${compact ? 'compact' : ''}`} aria-label="未公开的牌"><span>♠</span></div>;
  }
  const rank = ranks[card[0]] || card[0];
  const suit = suits[card[1]] || card[1];
  const red = card[1] === 'h' || card[1] === 'd';
  return (
    <div className={`playing-card ${red ? 'red' : 'black'} ${compact ? 'compact' : ''}`} aria-label={`${rank}${suit}`}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit">{suit}</span>
    </div>
  );
}
