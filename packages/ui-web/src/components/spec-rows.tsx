export function SpecRows({ rows }: { rows: Array<[label: string, value: string]> }) {
  return (
    <dl className="divide-y">
      {rows.map(([label, value], i) => (
        <div key={`${label}-${i}`} className="grid gap-2 py-3 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium">{label}</dt>
          <dd className="whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
