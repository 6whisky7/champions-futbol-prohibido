export function ChampionCelebration({ names, artwork, colors }: {
  names: string[];
  artwork: string;
  colors: string[];
}) {
  const [primary, secondary] = colors;
  return (
    <div style={{
      display: "flex", position: "relative", width: 948, height: 558, flexShrink: 0,
      alignItems: "flex-end", justifyContent: "center",
    }}>
      {Array.from({ length: 42 }, (_, index) => (
        <div key={index} style={{
          position: "absolute", left: (index * 137 + 37) % 928, top: (index * 83 + 29) % 465,
          width: 4 + index % 8, height: 4 + index % 6, backgroundColor: index % 3 ? primary : secondary,
          opacity: 0.27 + index % 4 / 9, transform: `rotate(${index * 39}deg)`,
        }} />
      ))}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={artwork} alt="" width={948} height={514} style={{ position: "absolute", bottom: 32, left: 0, objectFit: "contain" }} />
      <div style={{ display: "flex", width: 732, justifyContent: "space-between", gap: 14 }}>
        {names.map((name, index) => (
          <div key={index} style={{
            display: "flex", flex: 1, minWidth: 0, justifyContent: "center", alignItems: "center",
            minHeight: 54, padding: "6px 8px", borderTop: `3px solid ${primary}`, backgroundColor: "#100e14",
            textAlign: "center", fontSize: name.length > 16 ? 24 : 34, wordBreak: "break-word",
          }}>{name}</div>
        ))}
      </div>
    </div>
  );
}
