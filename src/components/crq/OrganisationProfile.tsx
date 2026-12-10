import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { getSupabase } from '@/lib/supabase';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { EMPLOYEE_BANDS } from '@/engine/externalLoss';

/** NAICS 2022 sectors. */
export const NAICS_SECTORS: Array<[string, string]> = [
  ['11', 'Agriculture, forestry, fishing'], ['21', 'Mining, oil and gas'], ['22', 'Utilities'], ['23', 'Construction'],
  ['31', 'Manufacturing'], ['42', 'Wholesale trade'], ['44', 'Retail trade'], ['48', 'Transportation and warehousing'],
  ['51', 'Information (software, telecoms, media)'], ['52', 'Finance and insurance'], ['53', 'Real estate'],
  ['54', 'Professional, scientific and technical services'], ['55', 'Management of companies'],
  ['56', 'Administrative and support services'], ['61', 'Educational services'], ['62', 'Health care and social assistance'],
  ['71', 'Arts, entertainment, recreation'], ['72', 'Accommodation and food services'], ['81', 'Other services'],
  ['92', 'Public administration'],
];
const NONE = 'none';

export function OrganisationProfile() {
  const { currentTenant } = useAuth();
  const t = currentTenant!;
  const isAdmin = hasRole(t.role, 'admin');
  const qc = useQueryClient();
  const profile = useQuery(['org-profile', t.tenant_id], async () => {
    const { data, error } = await getSupabase().from('tenants').select('industry_naics,employee_band').eq('id', t.tenant_id).single();
    if (error) throw new Error(error.message);
    return data as { industry_naics: string | null; employee_band: string | null };
  });
  const save = useMutation(async (a: { industry: string; band: string }) => {
    const { error } = await getSupabase().rpc('set_organisation_profile', { p_tenant: t.tenant_id, p_industry: a.industry, p_band: a.band });
    if (error) throw new Error(error.message);
  }, { onSuccess: () => { qc.invalidateQueries(['org-profile', t.tenant_id]); qc.invalidateQueries(['audit', t.tenant_id]); } });
  const [industry, setIndustry] = useState(NONE);
  const [band, setBand] = useState(NONE);
  useEffect(() => {
    if (!profile.data) return;
    setIndustry(profile.data.industry_naics?.slice(0, 2) ?? NONE);
    setBand(profile.data.employee_band ?? NONE);
  }, [profile.data]);
  const changed = profile.data && (industry !== (profile.data.industry_naics?.slice(0, 2) ?? NONE) || band !== (profile.data.employee_band ?? NONE));

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Organisation: industry and size</CardTitle>
        <CardDescription className="text-slate-400">
          Used to find public breaches at similar organisations when estimating how large a loss could be. Leave blank to compare
          against all organisations.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label className="text-slate-300">Industry (NAICS sector)</Label>
          <Select value={industry} onValueChange={setIndustry} disabled={!isAdmin}>
            <SelectTrigger className="w-80 bg-slate-800 border-slate-600 text-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not set</SelectItem>
              {NAICS_SECTORS.map(([code, name]) => <SelectItem key={code} value={code}>{code} · {name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-slate-300">Employees</Label>
          <Select value={band} onValueChange={setBand} disabled={!isAdmin}>
            <SelectTrigger className="w-44 bg-slate-800 border-slate-600 text-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not set</SelectItem>
              {EMPLOYEE_BANDS.map((b) => <SelectItem key={b} value={b}>{b.replace('-', ' to ').replace('+', ' or more')}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {isAdmin ? (
          <Button className="bg-blue-600 hover:bg-blue-700" disabled={!changed || save.isLoading}
            onClick={() => save.mutateAsync({ industry: industry === NONE ? '' : industry, band: band === NONE ? '' : band })
              .then(() => toast.success('Organisation profile saved. It applies from the next risk calculation.'))
              .catch((e) => toast.error((e as Error).message))}>
            Save
          </Button>
        ) : <span className="text-sm text-slate-400">Admins and owners can change this.</span>}
      </CardContent>
    </Card>
  );
}
