'use client';

import { DealerBillingPanel } from './payments';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Card, Input } from '@vehicles-marketplace/ui-web';
import { money } from '@vehicles-marketplace/utils';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import {
  DealerBulkReportSchema,
  DealerProfileSchema,
  DealerInventorySchema,
  DealerStaffSchema,
  DealerMembershipSchema,
  DealerInvitationSchema,
  DealerPerformanceSchema,
  type DealerBulkReport,
  type DealerPerformance,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { DealerStockEditor } from './dealer-stock-editor';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';

type Profile = z.infer<typeof DealerProfileSchema>;
type Inventory = z.infer<typeof DealerInventorySchema>;
type Staff = z.infer<typeof DealerStaffSchema>;
type Invitation = z.infer<typeof DealerInvitationSchema>;
const fieldClass = 'w-full rounded-md border border-border bg-surface px-3 py-2';
const panels = ['Inventory', 'Staff', 'Bulk upload', 'Performance', 'Billing', 'Profile'] as const;

export function DealerDashboard({ id }: { id: string }) {
  const { data: session, isPending } = useSession();
  const [profile, setProfile] = useState<Profile>();
  const [role, setRole] = useState<'OWNER' | 'MANAGER' | 'STAFF'>();
  const [inventory, setInventory] = useState<Inventory>();
  const [editingListing, setEditingListing] = useState<string>();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [uploadIds, setUploadIds] = useState<string[]>([]);
  const [report, setReport] = useState<DealerBulkReport>();
  const [performance, setPerformance] = useState<DealerPerformance>();
  const [panel, setPanel] = useState<(typeof panels)[number]>('Inventory');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'STAFF' | 'MANAGER'>('STAFF');
  const [company, setCompany] = useState('');
  const [file, setFile] = useState<File>();
  const params = { path: { id } };
  const canManage = role === 'OWNER' || role === 'MANAGER';

  const refreshInventory = useCallback(
    async (page = 1) => {
      setInventory(
        DealerInventorySchema.parse(
          checked(
            await apiClient.GET('/api/v1/dealers/{id}/inventory', {
              params: { path: { id }, query: { page } },
            }),
          ),
        ),
      );
    },
    [id],
  );
  const refreshStaff = useCallback(
    async (manage: boolean) => {
      setStaff(
        DealerStaffSchema.array().parse(
          checked(await apiClient.GET('/api/v1/dealers/{id}/staff', { params: { path: { id } } })),
        ),
      );
      if (manage)
        setInvites(
          DealerInvitationSchema.array().parse(
            checked(
              await apiClient.GET('/api/v1/dealers/{id}/invitations', { params: { path: { id } } }),
            ),
          ),
        );
    },
    [id],
  );
  const refresh = useCallback(async () => {
    const members = DealerMembershipSchema.array().parse(
      checked(await apiClient.GET('/api/v1/dealers/me')),
    );
    const member = members.find((member) => member.dealerId === id);
    if (!member) throw new Error('You do not have access to this dealership.');
    setRole(member.role);
    setProfile(
      DealerProfileSchema.parse(
        checked(await apiClient.GET('/api/v1/dealers/{id}', { params: { path: { id } } })),
      ),
    );
    await Promise.all([refreshInventory(), refreshStaff(member.role !== 'STAFF')]);
    setUploadIds(
      (
        await apiClient.GET('/api/v1/dealers/{id}/bulk-upload', { params: { path: { id } } })
      ).data?.map((row) => row.id) ?? [],
    );
  }, [id, refreshInventory, refreshStaff]);
  useEffect(() => {
    if (session)
      void Promise.resolve()
        .then(refresh)
        .catch((error) => setError(errorMessage(error)));
  }, [session, refresh]);
  const loadReport = useCallback(
    async (uploadId: string) => {
      const data = DealerBulkReportSchema.parse(
        checked(
          await apiClient.GET('/api/v1/dealers/{id}/bulk-upload/{uploadId}', {
            params: { path: { id, uploadId } },
          }),
        ),
      );
      setReport(data);
      if (data.status === 'COMPLETED') await refreshInventory();
    },
    [id, refreshInventory],
  );
  useEffect(() => {
    if (!report || !['QUEUED', 'PROCESSING'].includes(report.status)) return;
    const timer = setTimeout(
      () => void loadReport(report.id).catch((error) => setError(errorMessage(error))),
      2000,
    );
    return () => clearTimeout(timer);
  }, [report, loadReport]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function loadPerformance() {
    setPerformance(
      DealerPerformanceSchema.parse(
        checked(await apiClient.GET('/api/v1/dealers/{id}/performance', { params })),
      ),
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Link href="/dealers" className="underline">
        Your dealerships
      </Link>
      {isPending ? (
        <p>Loading account...</p>
      ) : !session ? (
        <Link href="/login">Sign in</Link>
      ) : (
        <>
          {error && (
            <p role="alert" className="text-error">
              {error}
            </p>
          )}
          {!profile || !role ? (
            !error && <p>Loading dealership...</p>
          ) : (
            <>
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <h1 className="text-3xl font-semibold">{profile.businessName}</h1>
                  <p className="text-textMuted">
                    {role} {profile.verifiedAt && '- Companies House verified'}
                  </p>
                </div>
                <div className="flex gap-4">
                  <Link className="underline" href={'/dealers/' + id}>
                    Public profile
                  </Link>
                  <Link className="underline" href="/messages">
                    Shared leads & messages
                  </Link>
                </div>
              </div>
              <nav className="flex flex-wrap gap-2" aria-label="Dealer dashboard">
                {panels.map((item) => (
                  <Button
                    key={item}
                    variant={panel === item ? 'primary' : 'secondary'}
                    onClick={() => {
                      setPanel(item);
                      if (item === 'Performance' && !performance) void run(loadPerformance);
                    }}
                  >
                    {item}
                  </Button>
                ))}
              </nav>
              {panel === 'Inventory' && (
                <Card className="space-y-4 p-5">
                  <div className="flex justify-between gap-3">
                    <h2 className="text-xl font-semibold">Inventory ({inventory?.total ?? 0})</h2>
                    <Link
                      className="underline"
                      href={'/sell/new/vehicle?dealerId=' + encodeURIComponent(id)}
                    >
                      Create advert
                    </Link>
                  </div>
                  <div className="divide-y divide-border">
                    {inventory?.items.map((item) => (
                      <div
                        className="flex flex-wrap items-center justify-between gap-3 py-4"
                        key={item.id}
                      >
                        <div>
                          <strong>{item.title || item.registration || 'Untitled advert'}</strong>
                          <p>
                            {item.registration} - {item.mileageMiles.toLocaleString()} miles -{' '}
                            {money(item.pricePence)}
                          </p>
                          <p className="text-sm text-textMuted">{item.status}</p>
                        </div>
                        <div className="flex gap-3">
                          {item.status === 'DRAFT' ? (
                            <Link className="underline" href={'/sell/' + item.id}>
                              Continue draft
                            </Link>
                          ) : (
                            ['LIVE', 'PAUSED', 'RESERVED'].includes(item.status) && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setEditingListing(item.id)}
                              >
                                Edit advert
                              </Button>
                            )
                          )}
                          {item.status !== 'SUSPENDED' && (
                            <Link className="underline" href={'/my-adverts/' + item.id}>
                              Performance
                            </Link>
                          )}
                        </div>
                        {editingListing === item.id && (
                          <DealerStockEditor
                            id={item.id}
                            close={() => setEditingListing(undefined)}
                            onSaved={() => refreshInventory(inventory?.page)}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {inventory && (
                    <div className="flex items-center gap-3">
                      <Button
                        disabled={inventory.page <= 1 || busy}
                        variant="secondary"
                        onClick={() => void run(() => refreshInventory(inventory.page - 1))}
                      >
                        Previous
                      </Button>
                      <span>Page {inventory.page}</span>
                      <Button
                        disabled={inventory.page * 25 >= inventory.total || busy}
                        variant="secondary"
                        onClick={() => void run(() => refreshInventory(inventory.page + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </Card>
              )}
              {panel === 'Staff' && (
                <Card className="space-y-4 p-5">
                  <h2 className="text-xl font-semibold">Staff</h2>
                  {staff.map((member) => (
                    <div
                      key={member.userId}
                      className="flex flex-wrap justify-between items-center gap-3 border-b border-border py-3"
                    >
                      <div>
                        <strong>{member.displayName || member.email}</strong>
                        <p>
                          {member.email} - {member.role}
                        </p>
                      </div>
                      {canManage &&
                        member.userId !== session.user.id &&
                        member.role !== 'OWNER' &&
                        (role === 'OWNER' || member.role === 'STAFF') && (
                          <div className="flex gap-2">
                            {role === 'OWNER' && (
                              <Button
                                variant="secondary"
                                disabled={busy}
                                onClick={() =>
                                  void run(async () => {
                                    checked(
                                      await apiClient.PATCH('/api/v1/dealers/{id}/staff/{userId}', {
                                        params: { path: { id, userId: member.userId } },
                                        body: {
                                          role: member.role === 'STAFF' ? 'MANAGER' : 'STAFF',
                                        },
                                      }),
                                    );
                                    await refreshStaff(true);
                                  })
                                }
                              >
                                {member.role === 'STAFF' ? 'Promote to manager' : 'Change to staff'}
                              </Button>
                            )}
                            <Button
                              variant="destructive"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  checked(
                                    await apiClient.DELETE('/api/v1/dealers/{id}/staff/{userId}', {
                                      params: { path: { id, userId: member.userId } },
                                    }),
                                  );
                                  await refreshStaff(true);
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        )}
                    </div>
                  ))}
                  {canManage && (
                    <>
                      <form
                        className="flex flex-wrap gap-3 items-end"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run(async () => {
                            checked(
                              await apiClient.POST('/api/v1/dealers/{id}/invitations', {
                                params,
                                body: { email, role: inviteRole },
                              }),
                            );
                            setEmail('');
                            await refreshStaff(true);
                          });
                        }}
                      >
                        <label className="flex-1 grid gap-1">
                          Staff email
                          <Input
                            type="email"
                            required
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                          />
                        </label>
                        <label className="grid gap-1">
                          Role
                          <select
                            className={fieldClass}
                            value={inviteRole}
                            onChange={(event) =>
                              setInviteRole(event.target.value === 'MANAGER' ? 'MANAGER' : 'STAFF')
                            }
                          >
                            <option value="STAFF">Staff</option>
                            {role === 'OWNER' && <option value="MANAGER">Manager</option>}
                          </select>
                        </label>
                        <Button loading={busy} type="submit">
                          Invite
                        </Button>
                      </form>
                      <p className="text-sm text-textMuted">
                        Invited users can accept from their dealer dashboard after verifying their
                        email.
                      </p>
                      {invites.map((invite) => (
                        <div key={invite.id} className="flex justify-between gap-3">
                          <span>
                            {invite.email} - {invite.role} - Pending
                          </span>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                checked(
                                  await apiClient.DELETE(
                                    '/api/v1/dealers/{id}/invitations/{invitationId}',
                                    { params: { path: { id, invitationId: invite.id } } },
                                  ),
                                );
                                await refreshStaff(true);
                              })
                            }
                          >
                            Revoke
                          </Button>
                        </div>
                      ))}
                    </>
                  )}
                </Card>
              )}
              {panel === 'Bulk upload' && (
                <Card className="p-5 space-y-4">
                  <h2 className="text-xl font-semibold">Bulk upload</h2>
                  {canManage && (
                    <>
                      <p>
                        Upload a CSV with registration, mileageMiles and pricePence columns.
                        Optional columns are derivativeId, title and description. Review and publish
                        the resulting drafts individually.
                      </p>
                      <a
                        className="underline"
                        download="dealer-stock.csv"
                        href={
                          'data:text/csv;charset=utf-8,' +
                          encodeURIComponent(
                            'registration,mileageMiles,pricePence,derivativeId,title,description\n',
                          )
                        }
                      >
                        Download CSV template
                      </a>
                      <form
                        className="flex flex-wrap gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!file) return;
                          void run(async () => {
                            const data = new FormData();
                            data.append('file', file);
                            const upload = checked(
                              await apiClient.POST('/api/v1/dealers/{id}/bulk-upload', {
                                params,
                                body: { file: file.name },
                                bodySerializer: () => data,
                              }),
                            ) as { id: string };
                            setUploadIds((ids) => [upload.id, ...ids]);
                            await loadReport(upload.id);
                          });
                        }}
                      >
                        <input
                          className="max-w-full"
                          type="file"
                          accept=".csv,text/csv"
                          required
                          onChange={(event) => setFile(event.target.files?.[0])}
                        />
                        <Button loading={busy} type="submit">
                          Upload CSV
                        </Button>
                      </form>
                    </>
                  )}
                  {uploadIds.length > 0 && (
                    <label className="grid gap-1">
                      Recent imports
                      <select
                        className={fieldClass}
                        value={report?.id ?? ''}
                        onChange={(event) => {
                          if (event.target.value) void run(() => loadReport(event.target.value));
                        }}
                      >
                        <option value="">Select an import</option>
                        {uploadIds.map((upload) => (
                          <option key={upload} value={upload}>
                            {upload}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {report && (
                    <>
                      <p role="status">
                        {report.status} - {report.totalRows} rows - {report.recordsCreated} created,{' '}
                        {report.warnings} warnings, {report.errors} errors
                      </p>
                      <div className="divide-y divide-border">
                        {report.rows.map((row) => (
                          <div className="py-3" key={row.rowNumber}>
                            <strong>
                              Row {row.rowNumber} - {row.registration}
                            </strong>
                            {row.errors.map((message) => (
                              <p key={message} className="text-error">
                                {message}
                              </p>
                            ))}
                            {row.warnings.map((message) => (
                              <p key={message}>{message}</p>
                            ))}
                            {row.listingId && (
                              <Link className="underline" href={'/sell/' + row.listingId}>
                                Review draft
                              </Link>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </Card>
              )}
              {panel === 'Performance' && (
                <Card className="p-5 space-y-4">
                  <div className="flex justify-between">
                    <h2 className="text-xl font-semibold">Stock performance (30 days)</h2>
                    <Button
                      variant="secondary"
                      loading={busy}
                      onClick={() => void run(loadPerformance)}
                    >
                      Refresh
                    </Button>
                  </div>
                  {performance && (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          ['Impressions', performance.impressions],
                          ['Views', performance.views],
                          ['Enquiries', performance.enquiries],
                        ].map(([label, value]) => (
                          <div key={label} className="rounded-lg bg-surface p-3">
                            <p>{label}</p>
                            <p className="text-2xl font-semibold">
                              {Number(value).toLocaleString()}
                            </p>
                          </div>
                        ))}
                      </div>
                      <p>{performance.coach}</p>
                      {performance.listings.map((row) => (
                        <div className="border-t border-border py-3" key={row.id}>
                          <Link className="font-semibold underline" href={'/my-adverts/' + row.id}>
                            {row.title}
                          </Link>
                          <p>
                            {row.views} views -{' '}
                            {row.ctr === null
                              ? 'No impressions'
                              : (row.ctr * 100).toFixed(1) + '% CTR'}{' '}
                            - Advert score {row.advertScore}
                          </p>
                          <p>
                            {[
                              row.underperforming && 'Underperforming',
                              row.overpriced && 'Potentially overpriced',
                              row.missingPhotos && 'Missing photos',
                              row.highDemand && 'High demand',
                            ]
                              .filter(Boolean)
                              .join(' - ')}
                          </p>
                        </div>
                      ))}
                    </>
                  )}
                </Card>
              )}
              {panel === 'Billing' && <DealerBillingPanel id={id} />}
              {panel === 'Profile' && (
                <Card className="p-5 space-y-4">
                  <h2 className="text-xl font-semibold">Dealer profile</h2>
                  <p>
                    {profile.rating === null
                      ? 'No reviews yet'
                      : profile.rating.toFixed(1) + ' / 5 - ' + profile.reviewCount + ' reviews'}
                  </p>
                  {role === 'OWNER' && (
                    <>
                      <form
                        className="space-y-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run(async () => {
                            setProfile(
                              DealerProfileSchema.parse(
                                checked(
                                  await apiClient.PATCH('/api/v1/dealers/{id}', {
                                    params,
                                    body: {
                                      businessName: profile.businessName,
                                      description: profile.description,
                                      logoUrl: profile.logoUrl || null,
                                    },
                                  }),
                                ),
                              ),
                            );
                          });
                        }}
                      >
                        <label className="grid gap-1">
                          Business name
                          <Input
                            value={profile.businessName}
                            required
                            onChange={(event) =>
                              setProfile({ ...profile, businessName: event.target.value })
                            }
                          />
                        </label>
                        <label className="grid gap-1">
                          Description
                          <textarea
                            className={fieldClass}
                            rows={4}
                            value={profile.description ?? ''}
                            onChange={(event) =>
                              setProfile({ ...profile, description: event.target.value })
                            }
                          />
                        </label>
                        <label className="grid gap-1">
                          Logo URL
                          <Input
                            type="url"
                            value={profile.logoUrl ?? ''}
                            onChange={(event) =>
                              setProfile({ ...profile, logoUrl: event.target.value })
                            }
                          />
                        </label>
                        <Button loading={busy} type="submit">
                          Save profile
                        </Button>
                      </form>
                      <form
                        className="flex items-end gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void run(async () => {
                            setProfile(
                              DealerProfileSchema.parse(
                                checked(
                                  await apiClient.POST('/api/v1/dealers/{id}/verify', {
                                    params,
                                    body: { companyNumber: company },
                                  }),
                                ),
                              ),
                            );
                          });
                        }}
                      >
                        <label className="grid gap-1 flex-1">
                          Companies House number
                          <Input
                            required
                            maxLength={8}
                            minLength={8}
                            value={company}
                            onChange={(event) => setCompany(event.target.value.toUpperCase())}
                          />
                        </label>
                        <Button loading={busy} type="submit">
                          Verify business
                        </Button>
                      </form>
                      <p>
                        {profile.verifiedAt
                          ? 'Verified company ' + profile.companiesHouseNumber
                          : 'Verify your registered company name and active status.'}
                      </p>
                    </>
                  )}
                </Card>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
