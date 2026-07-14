import Wizard from "./wizard";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-semibold text-slate-900">
        Nuevo caso — Petición I-130
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        Captura los datos del caso. Un preparador debe revisar el PDF
        generado antes de cualquier presentación — esta herramienta no
        decide qué formulario aplica ni ofrece asesoría legal.
      </p>
      <Wizard />
    </main>
  );
}
