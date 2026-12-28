/** A friend sees games; the admin, who pays for them, sees dollars. */
export function GamesLeft({
  gamesLeft,
  budget,
}: {
  gamesLeft: number | null;
  budget: { left: number; endsToday: boolean };
}) {
  return (
    <div className="arc-games-left">
      {gamesLeft === null ? `$${budget.left.toFixed(2)}` : gamesLeft}
      <small>
        {gamesLeft === null
          ? `left to spend ${budget.endsToday ? 'today' : 'in all'}, for everyone`
          : `${gamesLeft === 1 ? 'game' : 'games'} left to make${gamesLeft ? ', roughly' : ''}`}
      </small>
    </div>
  );
}
