import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { licensingService } from '@/services/licensingService';
import { tenantService } from '@/services/tenantService';
import { LicenseTier } from '@/types/licensing';

export function LicenseDisplay() {
  const [currentTier, setCurrentTier] = useState<LicenseTier | null>(null);

  useEffect(() => {
    const currentUser = tenantService.getCurrentUser();
    if (currentUser?.tenant_id) {
      const tier = licensingService.getCurrentLicenseTier(currentUser.tenant_id);
      setCurrentTier(tier || null);
    }
  }, []);

  if (!currentTier) {
    return null;
  }

  const getTierColor = (tierId: string) => {
    switch (tierId) {
      case 'essential':
        return 'bg-slate-500/20 text-slate-400 border-slate-500';
      case 'professional':
        return 'bg-blue-500/20 text-blue-400 border-blue-500';
      case 'enterprise':
        return 'bg-purple-500/20 text-purple-400 border-purple-500';
      case 'enterprise_plus':
        return 'bg-gold-500/20 text-yellow-400 border-yellow-500';
      case 'oem_partner':
        return 'bg-green-500/20 text-green-400 border-green-500';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500';
    }
  };

  return (
    <Badge variant="outline" className={`${getTierColor(currentTier.tier_id)} text-xs`}>
      {currentTier.name}
    </Badge>
  );
}