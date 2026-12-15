"use client";
export default function ErrorView() {
  return (
    <main className="management-page page-width">
      <p role="alert">No se pudieron consultar las estadísticas.</p>
      <button
        className="trophy-button"
        onClick={() => window.location.reload()}
      >
        Reintentar
      </button>
    </main>
  );
}
