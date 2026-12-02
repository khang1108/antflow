
export function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="af-subcard space-y-2 p-4" data-testid={testId}>
      <h3 className="text-xs font-semibold text-zinc-100">{title}</h3>
      {children}
    </section>
  );
}
