import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/components/AuthProvider';

export function TenantSwitcher() {
  const { tenants, currentTenant, setCurrentTenantId } = useAuth();
  if (!currentTenant) return null;
  return (
    <div className="flex items-center gap-2">
      {tenants.length > 1 ? (
        <Select value={currentTenant.tenant_id} onValueChange={setCurrentTenantId}>
          <SelectTrigger className="w-56 bg-slate-700/50 border-slate-600 text-white"><SelectValue /></SelectTrigger>
          <SelectContent>{tenants.map((t) => <SelectItem key={t.tenant_id} value={t.tenant_id}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
      ) : (
        <span className="text-slate-200">{currentTenant.name}</span>
      )}
      <Badge variant="outline" className="border-slate-500 text-slate-300">{currentTenant.role}</Badge>
      {currentTenant.is_demo && <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/50">Demo data</Badge>}
    </div>
  );
}
