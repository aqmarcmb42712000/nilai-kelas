import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatScore } from "@/lib/grades/model";

type BarPoint = { label: string; jumlah: number };

function Tip({
  active,
  payload,
  label,
  asScore,
}: {
  active?: boolean;
  payload?: { value?: number }[];
  label?: string;
  asScore: boolean;
}) {
  if (!active || !payload?.length) return null;
  const value = payload[0]?.value;
  return (
    <div className="rounded-sm border border-line bg-surface px-2.5 py-1.5 text-sm text-ink">
      <div className="text-muted">{label}</div>
      <div className="font-medium tabular-nums">
        {asScore ? formatScore(value ?? null) : value} {asScore ? "" : "siswa"}
      </div>
    </div>
  );
}

export function ClassChart({
  title,
  points,
  asScore,
}: {
  title: string;
  points: BarPoint[];
  asScore: boolean;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <h2 className="mb-3 text-sm font-medium text-muted">{title}</h2>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} barSize={28} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis
              dataKey="label"
              tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              interval={0}
            />
            <YAxis
              domain={asScore ? [0, 100] : [0, "auto"]}
              allowDecimals={false}
              width={32}
              tick={{ fill: "var(--color-faint)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--color-inset)" }}
              content={<Tip asScore={asScore} />}
            />
            <Bar dataKey="jumlah" fill="var(--color-accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
