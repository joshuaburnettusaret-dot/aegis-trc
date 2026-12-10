import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { ArrowLeft, Database, KeyRound, ScrollText, Server, ShieldCheck, Users } from 'lucide-react';

/**
 * Trust & security page. Every statement here must describe something the software actually does today.
 * Do not add certifications, audits, SLAs or third-party attestations unless they exist and can be evidenced.
 */
const controls = [
  {
    icon: Users,
    title: 'Tenant isolation',
    body: 'Each organisation is a separate tenant. PostgreSQL row-level security restricts every table to members of that tenant. Automated isolation tests run against a live stack on every code change.',
  },
  {
    icon: KeyRound,
    title: 'Roles enforced in the database',
    body: 'Owner, admin, analyst and viewer roles are stored in the database and checked by the database itself, not by the browser. Self-registration is off by default; administrators add users.',
  },
  {
    icon: ScrollText,
    title: 'Audit trail',
    body: 'Changes to entities, assets, scenarios, simulation runs and membership are recorded by database triggers. Users cannot write or edit audit records, and risk events and simulation results are insert-only.',
  },
  {
    icon: Server,
    title: 'Self-hosted deployment',
    body: 'AEGIS-TRC runs on infrastructure chosen by the deploying organisation (a VPS or on-premises server). Data stays in that environment; the software sends no data to Aegis.',
  },
  {
    icon: Database,
    title: 'Backups',
    body: 'The standard deployment takes a daily database backup with configurable retention. Off-host copies and restore testing are the operator’s responsibility.',
  },
  {
    icon: ShieldCheck,
    title: 'Secrets and code hygiene',
    body: 'Keys and passwords are generated per installation and kept out of source code. Every change is scanned for leaked secrets and checked by automated tests before release.',
  },
];

const operatorResponsibilities = [
  'TLS (HTTPS) is provided by the reverse proxy the operator places in front of the application.',
  'Encryption at rest depends on the host’s disk or volume encryption.',
  'Network access, operating-system patching and monitoring of the host are managed by the operator.',
];

export const TrustPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      <div className="fixed top-4 right-4 z-50">
        <Button onClick={() => navigate('/')} variant="outline" size="sm" className="bg-white/80 border-gray-300 hover:bg-white">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
      </div>

      <section className="py-16 px-4">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-4xl font-bold text-slate-900 mb-4">Security at AEGIS-TRC</h1>
          <p className="text-lg text-slate-700 max-w-3xl">
            This page describes the security controls built into the AEGIS-TRC software. It is a factual description of
            the product, not a certification.
          </p>
          <div className="mt-6 rounded-md border border-slate-300 bg-white p-4 text-slate-800">
            <strong>Certification status:</strong> AEGIS-TRC does not currently hold SOC 2, ISO 27001 or any other
            third-party security certification or audit report. If that changes, this page will say so and link to the
            evidence.
          </div>
        </div>
      </section>

      <section className="pb-12 px-4">
        <div className="max-w-4xl mx-auto grid gap-6 md:grid-cols-2">
          {controls.map(({ icon: Icon, title, body }) => (
            <Card key={title} className="bg-white">
              <CardHeader className="flex flex-row items-center gap-3 space-y-0">
                <Icon className="h-5 w-5 text-blue-700" />
                <CardTitle className="text-lg">{title}</CardTitle>
              </CardHeader>
              <CardContent className="text-slate-700">{body}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="pb-16 px-4">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl font-bold text-slate-900 mb-4">Operator responsibilities</h2>
          <ul className="list-disc pl-6 space-y-2 text-slate-700">
            {operatorResponsibilities.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <p className="mt-6 text-slate-700">
            Security questions about a specific deployment should go to that deployment&apos;s administrator.
          </p>
        </div>
      </section>
    </div>
  );
};
