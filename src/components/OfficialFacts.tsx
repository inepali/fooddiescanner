import { missingFact, type OfficialCheck } from "@/lib/references";

/** The FDA/EFSA facts a script was given, and whether the voiceover used one. Scripts from before the check show nothing. */
export default function OfficialFacts({ check, text }: { check?: OfficialCheck; text: string }) {
  if (!check) return null;
  const useful = check.facts.filter((f) => f.useful);
  const missing = missingFact(text, check.facts);
  return (
    <div className="space-y-1 rounded-2xl bg-neutral-50 p-3 text-sm">
      <p className="font-medium">FDA and EFSA facts</p>
      {!check.ok && <p className="text-amber-700">The lookup failed, so this script may be missing official facts. Rewrite it to try again.</p>}
      {check.ok && check.facts.length === 0 && <p className="text-neutral-500">Checked: nothing for the ingredients in this video.</p>}
      {useful.length > 0 && (
        <p className={missing ? "text-amber-700" : "text-green-700"}>
          {missing ? "The voiceover doesn\u2019t name the agency behind any of the key facts below." : "The voiceover names an agency with a key fact below. Check the wording against it."}
        </p>
      )}
      {check.facts.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs text-neutral-600">
          {check.facts.map((f, i) => (
            <li key={i}>
              {f.useful && <span className="font-medium">Key fact · </span>}
              {f.ingredient}: {f.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
