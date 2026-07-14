"use client";

import { useState } from "react";

type RelationshipType = "spouse" | "parent" | "child" | "sibling";

type PersonForm = {
  family_name: string;
  given_name: string;
  middle_name: string;
  date_of_birth: string;
  country_of_birth: string;
  sex: "M" | "F" | "";
  street_number_name: string;
  city_or_town: string;
  state: string;
  zip_code: string;
  country: string;
};

type FamilyMemberForm = {
  family_name: string;
  given_name: string;
  relationship: string;
  date_of_birth: string;
  country_of_birth: string;
};

const emptyPerson: PersonForm = {
  family_name: "",
  given_name: "",
  middle_name: "",
  date_of_birth: "",
  country_of_birth: "",
  sex: "",
  street_number_name: "",
  city_or_town: "",
  state: "",
  zip_code: "",
  country: "",
};

const STEPS = [
  "Relación",
  "Peticionario",
  "Beneficiario",
  "Empleo y familia",
  "Revisar y generar",
] as const;

export default function Wizard() {
  const [step, setStep] = useState(0);
  const [relationshipType, setRelationshipType] = useState<RelationshipType | "">("");
  const [childRelationshipDetail, setChildRelationshipDetail] = useState("");
  const [petitioner, setPetitioner] = useState<PersonForm>(emptyPerson);
  const [beneficiary, setBeneficiary] = useState<PersonForm>(emptyPerson);
  const [petitionerEmployer, setPetitionerEmployer] = useState("");
  const [petitionerOccupation, setPetitionerOccupation] = useState("");
  const [maritalStatus, setMaritalStatus] = useState("");
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberForm[]>([]);
  const [status, setStatus] = useState<"idle" | "saving" | "generating" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const canAdvanceFromStep0 = relationshipType !== "";
  const canAdvanceFromStep1 = petitioner.family_name.trim() !== "" && petitioner.given_name.trim() !== "";
  const canAdvanceFromStep2 = beneficiary.family_name.trim() !== "" && beneficiary.given_name.trim() !== "";

  function addFamilyMember() {
    setFamilyMembers((prev) => [
      ...prev,
      { family_name: "", given_name: "", relationship: "", date_of_birth: "", country_of_birth: "" },
    ]);
  }

  function updateFamilyMember(index: number, patch: Partial<FamilyMemberForm>) {
    setFamilyMembers((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  function removeFamilyMember(index: number) {
    setFamilyMembers((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleGenerate() {
    setStatus("saving");
    setErrorMessage("");

    const body = {
      relationship_type: relationshipType,
      child_relationship_detail: childRelationshipDetail || undefined,
      petitioner: toPersonPayload(petitioner),
      beneficiary: toPersonPayload(beneficiary),
      petitioner_employment: petitionerEmployer
        ? { employer_name: petitionerEmployer, occupation: petitionerOccupation || undefined }
        : undefined,
      petitioner_marital_status: maritalStatus || undefined,
      beneficiary_family_members: familyMembers
        .filter((m) => m.family_name && m.given_name && m.relationship)
        .map((m) => ({
          family_name: m.family_name,
          given_name: m.given_name,
          relationship: m.relationship,
          date_of_birth: m.date_of_birth || undefined,
          country_of_birth: m.country_of_birth || undefined,
        })),
    };

    try {
      const createRes = await fetch("/api/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!createRes.ok) {
        const data = await createRes.json().catch(() => ({}));
        throw new Error(data.error ?? "No se pudo guardar el caso");
      }
      const { caseId } = (await createRes.json()) as { caseId: number };

      setStatus("generating");
      const pdfRes = await fetch(`/api/cases/${caseId}/generate-i130`, { method: "POST" });
      if (!pdfRes.ok) {
        throw new Error("No se pudo generar el PDF");
      }
      const blob = await pdfRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `i-130_case-${caseId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);

      setStatus("idle");
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Error inesperado");
    }
  }

  return (
    <div className="mt-8">
      <ol className="mb-8 flex flex-wrap gap-2 text-xs font-medium text-slate-500">
        {STEPS.map((label, i) => (
          <li
            key={label}
            className={`rounded-full px-3 py-1 ${
              i === step ? "bg-slate-900 text-white" : i < step ? "bg-slate-200 text-slate-700" : "bg-slate-100"
            }`}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-medium">¿Cuál es la relación con el beneficiario?</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["spouse", "parent", "child", "sibling"] as RelationshipType[]).map((rel) => (
              <button
                key={rel}
                type="button"
                onClick={() => setRelationshipType(rel)}
                className={`rounded-lg border px-4 py-3 text-sm capitalize ${
                  relationshipType === rel
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-300 hover:border-slate-400"
                }`}
              >
                {relLabel(rel)}
              </button>
            ))}
          </div>

          {(relationshipType === "child" || relationshipType === "parent") && (
            <div>
              <label className="block text-sm font-medium text-slate-700">Detalle de la relación</label>
              <select
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                value={childRelationshipDetail}
                onChange={(e) => setChildRelationshipDetail(e.target.value)}
              >
                <option value="">Selecciona una opción</option>
                <option value="born_in_wedlock">Nacido dentro del matrimonio</option>
                <option value="stepchild">Hijastro/a</option>
                <option value="born_out_of_wedlock">Nacido fuera del matrimonio</option>
                <option value="adopted">Adoptado/a</option>
              </select>
            </div>
          )}
        </section>
      )}

      {step === 1 && (
        <PersonSection title="Datos del peticionario" person={petitioner} onChange={setPetitioner} />
      )}

      {step === 2 && (
        <PersonSection title="Datos del beneficiario" person={beneficiary} onChange={setBeneficiary} />
      )}

      {step === 3 && (
        <section className="space-y-6">
          <div>
            <h2 className="text-lg font-medium">Empleo del peticionario</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Empleador" value={petitionerEmployer} onChange={setPetitionerEmployer} />
              <Field label="Ocupación" value={petitionerOccupation} onChange={setPetitionerOccupation} />
            </div>
          </div>

          <div>
            <h2 className="text-lg font-medium">Estado civil del peticionario</h2>
            <select
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={maritalStatus}
              onChange={(e) => setMaritalStatus(e.target.value)}
            >
              <option value="">Selecciona una opción</option>
              <option value="single">Soltero/a</option>
              <option value="married">Casado/a</option>
              <option value="divorced">Divorciado/a</option>
              <option value="widowed">Viudo/a</option>
              <option value="separated">Separado/a</option>
              <option value="annulled">Anulado</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">Familia del beneficiario</h2>
              <button
                type="button"
                onClick={addFamilyMember}
                className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50"
              >
                + Agregar
              </button>
            </div>
            <div className="mt-3 space-y-3">
              {familyMembers.map((m, i) => (
                <div key={i} className="grid grid-cols-5 items-end gap-2 rounded-md border border-slate-200 p-3">
                  <Field label="Apellido" value={m.family_name} onChange={(v) => updateFamilyMember(i, { family_name: v })} />
                  <Field label="Nombre" value={m.given_name} onChange={(v) => updateFamilyMember(i, { given_name: v })} />
                  <div>
                    <label className="block text-xs font-medium text-slate-500">Relación</label>
                    <select
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      value={m.relationship}
                      onChange={(e) => updateFamilyMember(i, { relationship: e.target.value })}
                    >
                      <option value="">--</option>
                      <option value="spouse">Cónyuge</option>
                      <option value="son">Hijo</option>
                      <option value="daughter">Hija</option>
                    </select>
                  </div>
                  <Field
                    label="Nac. (país)"
                    value={m.country_of_birth}
                    onChange={(v) => updateFamilyMember(i, { country_of_birth: v })}
                  />
                  <button
                    type="button"
                    onClick={() => removeFamilyMember(i)}
                    className="h-9 rounded-md border border-red-200 px-2 text-xs text-red-600 hover:bg-red-50"
                  >
                    Quitar
                  </button>
                </div>
              ))}
              {familyMembers.length === 0 && (
                <p className="text-sm text-slate-400">Sin miembros de familia agregados.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {step === 4 && (
        <section className="space-y-4">
          <h2 className="text-lg font-medium">Revisión</h2>
          <p className="text-sm text-slate-500">
            Verifica los datos antes de generar el PDF. La descarga es un
            borrador de trabajo — un preparador humano debe revisarlo antes
            de cualquier presentación ante USCIS.
          </p>
          <div className="rounded-md border border-slate-200 p-4 text-sm">
            <p><strong>Relación:</strong> {relLabel(relationshipType as RelationshipType)}</p>
            <p className="mt-2"><strong>Peticionario:</strong> {petitioner.given_name} {petitioner.middle_name} {petitioner.family_name}</p>
            <p><strong>Beneficiario:</strong> {beneficiary.given_name} {beneficiary.middle_name} {beneficiary.family_name}</p>
          </div>

          {status === "error" && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errorMessage}</p>
          )}

          <button
            type="button"
            onClick={handleGenerate}
            disabled={status === "saving" || status === "generating"}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {status === "saving" ? "Guardando caso..." : status === "generating" ? "Generando PDF..." : "Generar I-130"}
          </button>
        </section>
      )}

      <div className="mt-8 flex justify-between border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
          className="rounded-md px-4 py-2 text-sm text-slate-600 disabled:opacity-0"
        >
          Atrás
        </button>
        {step < STEPS.length - 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            disabled={
              (step === 0 && !canAdvanceFromStep0) ||
              (step === 1 && !canAdvanceFromStep1) ||
              (step === 2 && !canAdvanceFromStep2)
            }
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            Siguiente
          </button>
        )}
      </div>
    </div>
  );
}

function relLabel(rel: RelationshipType | "") {
  switch (rel) {
    case "spouse":
      return "Cónyuge";
    case "parent":
      return "Padre/Madre";
    case "child":
      return "Hijo/a";
    case "sibling":
      return "Hermano/a";
    default:
      return "";
  }
}

function toPersonPayload(p: PersonForm) {
  return {
    family_name: p.family_name,
    given_name: p.given_name,
    middle_name: p.middle_name || undefined,
    date_of_birth: p.date_of_birth || undefined,
    country_of_birth: p.country_of_birth || undefined,
    sex: p.sex || undefined,
    address:
      p.street_number_name && p.city_or_town && p.country
        ? {
            street_number_name: p.street_number_name,
            city_or_town: p.city_or_town,
            state: p.state || undefined,
            zip_code: p.zip_code || undefined,
            country: p.country,
          }
        : undefined,
  };
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-500">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
      />
    </div>
  );
}

function PersonSection({
  title,
  person,
  onChange,
}: {
  title: string;
  person: PersonForm;
  onChange: (p: PersonForm) => void;
}) {
  function set<K extends keyof PersonForm>(key: K, value: PersonForm[K]) {
    onChange({ ...person, [key]: value });
  }

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-medium">{title}</h2>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Apellido" value={person.family_name} onChange={(v) => set("family_name", v)} />
        <Field label="Nombre" value={person.given_name} onChange={(v) => set("given_name", v)} />
        <Field label="Segundo nombre" value={person.middle_name} onChange={(v) => set("middle_name", v)} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Fecha de nacimiento" type="date" value={person.date_of_birth} onChange={(v) => set("date_of_birth", v)} />
        <Field label="País de nacimiento" value={person.country_of_birth} onChange={(v) => set("country_of_birth", v)} />
        <div>
          <label className="block text-xs font-medium text-slate-500">Sexo</label>
          <select
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={person.sex}
            onChange={(e) => set("sex", e.target.value as PersonForm["sex"])}
          >
            <option value="">--</option>
            <option value="M">Masculino</option>
            <option value="F">Femenino</option>
          </select>
        </div>
      </div>

      <h3 className="text-sm font-medium text-slate-600">Dirección</h3>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Calle y número" value={person.street_number_name} onChange={(v) => set("street_number_name", v)} />
        <Field label="Ciudad" value={person.city_or_town} onChange={(v) => set("city_or_town", v)} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Estado" value={person.state} onChange={(v) => set("state", v)} />
        <Field label="Código postal" value={person.zip_code} onChange={(v) => set("zip_code", v)} />
        <Field label="País" value={person.country} onChange={(v) => set("country", v)} />
      </div>
    </section>
  );
}
