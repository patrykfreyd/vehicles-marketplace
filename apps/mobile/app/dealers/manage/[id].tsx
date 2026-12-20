import { useCallback, useEffect, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { ScrollView, View } from 'react-native';
import { Button, Input, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { money } from '@vehicles-marketplace/utils';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import {
  DealerMembershipSchema,
  DealerProfileSchema,
  DealerInventorySchema,
  DealerStaffSchema,
  DealerInvitationSchema,
  DealerPerformanceSchema,
  DealerBulkReportSchema,
  type DealerPerformance,
  type DealerBulkReport,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { Copy, Panel, Alert } from '../../../components/advert-wizard/shared';
import { DealerStockEditor } from '../../../components/dealer-stock-editor';
import { DealerBillingPanel } from '../../../components/payments';
import { apiClient } from '../../../lib/api-client';
import { useSession } from '../../../lib/auth-client';

export default function ManageDealer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: session } = useSession();
  const { tokens } = useTheme();
  const [profile, setProfile] = useState<z.infer<typeof DealerProfileSchema>>();
  const [inventory, setInventory] = useState<z.infer<typeof DealerInventorySchema>>();
  const [editingListing, setEditingListing] = useState<string>();
  const [staff, setStaff] = useState<z.infer<typeof DealerStaffSchema>[]>([]);
  const [invites, setInvites] = useState<z.infer<typeof DealerInvitationSchema>[]>([]);
  const [role, setRole] = useState<string>();
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'STAFF' | 'MANAGER'>('STAFF');
  const [company, setCompany] = useState('');
  const [performance, setPerformance] = useState<DealerPerformance>();
  const [uploads, setUploads] = useState<string[]>([]);
  const [report, setReport] = useState<DealerBulkReport>();
  const [selectedFile, setSelectedFile] = useState<DocumentPicker.DocumentPickerAsset>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = { path: { id } };
  const manage = role === 'OWNER' || role === 'MANAGER';
  const loadInventory = useCallback(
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
  const refresh = useCallback(async () => {
    const member = DealerMembershipSchema.array()
      .parse(checked(await apiClient.GET('/api/v1/dealers/me')))
      .find((member) => member.dealerId === id);
    if (!member) throw new Error('You do not have access to this dealership.');
    setRole(member.role);
    setProfile(
      DealerProfileSchema.parse(
        checked(await apiClient.GET('/api/v1/dealers/{id}', { params: { path: { id } } })),
      ),
    );
    setStaff(
      DealerStaffSchema.array().parse(
        checked(await apiClient.GET('/api/v1/dealers/{id}/staff', { params: { path: { id } } })),
      ),
    );
    if (member.role !== 'STAFF')
      setInvites(
        DealerInvitationSchema.array().parse(
          checked(
            await apiClient.GET('/api/v1/dealers/{id}/invitations', { params: { path: { id } } }),
          ),
        ),
      );
    setUploads(
      (
        await apiClient.GET('/api/v1/dealers/{id}/bulk-upload', { params: { path: { id } } })
      ).data?.map((row) => row.id) ?? [],
    );
    await loadInventory();
  }, [id, loadInventory]);
  useEffect(() => {
    if (session)
      void Promise.resolve()
        .then(refresh)
        .catch((error) => setError(errorMessage(error)));
  }, [session, refresh]);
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
  const getReport = useCallback(
    async (uploadId: string) => {
      const data = DealerBulkReportSchema.parse(
        checked(
          await apiClient.GET('/api/v1/dealers/{id}/bulk-upload/{uploadId}', {
            params: { path: { id, uploadId } },
          }),
        ),
      );
      setReport(data);
      if (data.status === 'COMPLETED') await loadInventory();
    },
    [id, loadInventory],
  );
  useEffect(() => {
    if (!report || !['QUEUED', 'PROCESSING'].includes(report.status)) return;
    const timer = setTimeout(
      () => void getReport(report.id).catch((error) => setError(errorMessage(error))),
      2000,
    );
    return () => clearTimeout(timer);
  }, [report, getReport]);
  return (
    <ScrollView
      contentContainerStyle={rnStyle({ padding: 16, gap: 14, backgroundColor: tokens.background })}
    >
      <Link href="/dealers">Your dealerships</Link>
      <Alert>{error}</Alert>
      {!profile || !role ? (
        <Copy>Loading dealership...</Copy>
      ) : (
        <>
          <Copy kind="title">{profile.businessName}</Copy>
          <Copy>
            {role}
            {profile.verifiedAt ? ' - Companies House verified' : ''}
          </Copy>
          <Link href={{ pathname: '/dealers/[id]', params: { id } }}>
            Public profile and reviews
          </Link>
          <Link href="/messages">Shared leads and messages</Link>
          <DealerBillingPanel id={id} />
          <Panel>
            <Copy kind="heading">Inventory ({inventory?.total ?? 0})</Copy>
            <Link
              href={{
                pathname: '/sell/[listingId]/[step]',
                params: { listingId: 'new', step: 'vehicle', dealerId: id },
              }}
            >
              Create advert
            </Link>
            {inventory?.items.map((row) => (
              <View key={row.id} style={rnStyle({ gap: 5, paddingVertical: 8 })}>
                <Copy>
                  {row.title || row.registration} - {row.status}
                </Copy>
                <Copy>
                  {money(row.pricePence)} - {row.mileageMiles} miles
                </Copy>
                {row.status === 'DRAFT' ? (
                  <Link href={{ pathname: '/sell/[listingId]', params: { listingId: row.id } }}>
                    Review draft
                  </Link>
                ) : (
                  <Link
                    href={{ pathname: '/my-adverts/[listingId]', params: { listingId: row.id } }}
                  >
                    Advert performance
                  </Link>
                )}
                {['LIVE', 'PAUSED', 'RESERVED'].includes(row.status) && (
                  <Button variant="secondary" onPress={() => setEditingListing(row.id)}>
                    Edit advert
                  </Button>
                )}
                {editingListing === row.id && (
                  <DealerStockEditor
                    id={row.id}
                    close={() => setEditingListing(undefined)}
                    onSaved={() => loadInventory(inventory?.page)}
                  />
                )}
              </View>
            ))}
            {inventory && (
              <>
                <Button
                  variant="secondary"
                  disabled={busy || inventory.page <= 1}
                  onPress={() => void run(() => loadInventory(inventory.page - 1))}
                >
                  Previous page
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || inventory.page * 25 >= inventory.total}
                  onPress={() => void run(() => loadInventory(inventory.page + 1))}
                >
                  Next page
                </Button>
              </>
            )}
          </Panel>
          <Panel>
            <Copy kind="heading">Staff</Copy>
            {staff.map((member) => (
              <View key={member.userId} style={rnStyle({ gap: 5, paddingVertical: 8 })}>
                <Copy>
                  {member.displayName || member.email} - {member.role}
                </Copy>
                {manage &&
                  member.userId !== session?.user.id &&
                  member.role !== 'OWNER' &&
                  (role === 'OWNER' || member.role === 'STAFF') && (
                    <>
                      {role === 'OWNER' && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onPress={() =>
                            void run(async () => {
                              checked(
                                await apiClient.PATCH('/api/v1/dealers/{id}/staff/{userId}', {
                                  params: { path: { id, userId: member.userId } },
                                  body: { role: member.role === 'STAFF' ? 'MANAGER' : 'STAFF' },
                                }),
                              );
                              await refresh();
                            })
                          }
                        >
                          {member.role === 'STAFF' ? 'Promote to manager' : 'Change to staff'}
                        </Button>
                      )}
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onPress={() =>
                          void run(async () => {
                            checked(
                              await apiClient.DELETE('/api/v1/dealers/{id}/staff/{userId}', {
                                params: { path: { id, userId: member.userId } },
                              }),
                            );
                            await refresh();
                          })
                        }
                      >
                        Remove staff member
                      </Button>
                    </>
                  )}
              </View>
            ))}
            {manage && (
              <>
                <Input
                  accessibilityLabel="Staff email"
                  placeholder="Staff email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                {role === 'OWNER' && (
                  <Button
                    variant="secondary"
                    onPress={() => setInviteRole(inviteRole === 'STAFF' ? 'MANAGER' : 'STAFF')}
                  >
                    {'Role ' + inviteRole}
                  </Button>
                )}
                <Button
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      checked(
                        await apiClient.POST('/api/v1/dealers/{id}/invitations', {
                          params,
                          body: { email, role: inviteRole },
                        }),
                      );
                      setEmail('');
                      await refresh();
                    })
                  }
                >
                  Invite
                </Button>
                {invites.map((invite) => (
                  <View key={invite.id} style={rnStyle({ gap: 5 })}>
                    <Copy>
                      {invite.email} - {invite.role} - Pending
                    </Copy>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          checked(
                            await apiClient.DELETE(
                              '/api/v1/dealers/{id}/invitations/{invitationId}',
                              { params: { path: { id, invitationId: invite.id } } },
                            ),
                          );
                          await refresh();
                        })
                      }
                    >
                      Revoke invitation
                    </Button>
                  </View>
                ))}
              </>
            )}
          </Panel>
          <Panel>
            <Copy kind="heading">Stock performance (30 days)</Copy>
            <Button
              disabled={busy}
              variant="secondary"
              onPress={() =>
                void run(async () => {
                  setPerformance(
                    DealerPerformanceSchema.parse(
                      checked(await apiClient.GET('/api/v1/dealers/{id}/performance', { params })),
                    ),
                  );
                })
              }
            >
              Load performance
            </Button>
            {performance && (
              <>
                <Copy>
                  {performance.impressions} impressions - {performance.views} views -{' '}
                  {performance.enquiries} enquiries
                </Copy>
                <Copy>{performance.coach}</Copy>
                {performance.listings.map((row) => (
                  <View key={row.id} style={rnStyle({ gap: 4 })}>
                    <Link
                      href={{ pathname: '/my-adverts/[listingId]', params: { listingId: row.id } }}
                    >
                      {row.title}
                    </Link>
                    <Copy>
                      {row.views} views - Advert score {row.advertScore}
                    </Copy>
                    <Copy>
                      {[
                        row.underperforming && 'Underperforming',
                        row.overpriced && 'Potentially overpriced',
                        row.missingPhotos && 'Missing photos',
                        row.highDemand && 'High demand',
                      ]
                        .filter(Boolean)
                        .join(' - ')}
                    </Copy>
                  </View>
                ))}
              </>
            )}
          </Panel>
          <Panel>
            <Copy kind="heading">Bulk upload</Copy>
            {manage && (
              <>
                <Copy>
                  CSV columns: registration, mileageMiles, pricePence. Optional: derivativeId,
                  title, description.
                </Copy>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      const result = await DocumentPicker.getDocumentAsync({
                        type: [
                          'text/csv',
                          'text/comma-separated-values',
                          'application/vnd.ms-excel',
                        ],
                        copyToCacheDirectory: true,
                        multiple: false,
                      });
                      if (!result.canceled) setSelectedFile(result.assets[0]);
                    })
                  }
                >
                  {selectedFile?.name || 'Choose CSV'}
                </Button>
                <Button
                  disabled={busy || !selectedFile}
                  onPress={() =>
                    void run(async () => {
                      if (!selectedFile) return;
                      const data = new FormData();
                      data.append(
                        'file',
                        selectedFile.file ??
                          ({
                            uri: selectedFile.uri,
                            name: selectedFile.name,
                            type: selectedFile.mimeType || 'text/csv',
                          } as unknown as Blob),
                      );
                      const result = checked(
                        await apiClient.POST('/api/v1/dealers/{id}/bulk-upload', {
                          params,
                          body: { file: selectedFile.name },
                          bodySerializer: () => data,
                        }),
                      ) as { id: string };
                      setUploads((previous) => [result.id, ...previous]);
                      setSelectedFile(undefined);
                      await getReport(result.id);
                    })
                  }
                >
                  Upload CSV
                </Button>
              </>
            )}
            {uploads.map((uploadId) => (
              <Button
                key={uploadId}
                variant="secondary"
                disabled={busy}
                onPress={() => void run(() => getReport(uploadId))}
              >
                {uploadId === report?.id ? 'Refresh report' : 'View import ' + uploadId.slice(-8)}
              </Button>
            ))}
            {report && (
              <>
                <Copy>
                  {report.status} - {report.totalRows} rows - {report.recordsCreated} created -{' '}
                  {report.warnings} warnings - {report.errors} errors
                </Copy>
                {report.rows.map((row) => (
                  <View key={row.rowNumber} style={rnStyle({ gap: 4 })}>
                    <Copy>
                      Row {row.rowNumber} - {row.registration}
                    </Copy>
                    {row.errors.map((error) => (
                      <Copy key={error} kind="error">
                        {error}
                      </Copy>
                    ))}
                    {row.warnings.map((warning) => (
                      <Copy key={warning}>{warning}</Copy>
                    ))}
                    {row.listingId && (
                      <Link
                        href={{
                          pathname: '/sell/[listingId]',
                          params: { listingId: row.listingId },
                        }}
                      >
                        Review draft
                      </Link>
                    )}
                  </View>
                ))}
              </>
            )}
          </Panel>
          <Panel>
            <Copy kind="heading">Profile</Copy>
            <Copy>
              {profile.rating === null
                ? 'No reviews yet'
                : profile.rating.toFixed(1) + ' / 5 - ' + profile.reviewCount + ' reviews'}
            </Copy>
            {role === 'OWNER' && (
              <>
                <Input
                  accessibilityLabel="Business name"
                  value={profile.businessName}
                  onChangeText={(businessName) => setProfile({ ...profile, businessName })}
                />
                <Input
                  accessibilityLabel="Description"
                  placeholder="Description"
                  multiline
                  value={profile.description ?? ''}
                  onChangeText={(description) => setProfile({ ...profile, description })}
                />
                <Input
                  accessibilityLabel="Logo URL"
                  placeholder="Logo URL"
                  value={profile.logoUrl ?? ''}
                  onChangeText={(logoUrl) => setProfile({ ...profile, logoUrl })}
                />
                <Button
                  disabled={busy}
                  onPress={() =>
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
                    })
                  }
                >
                  Save profile
                </Button>
                <Input
                  accessibilityLabel="Companies House number"
                  placeholder="Companies House number"
                  value={company}
                  autoCapitalize="characters"
                  onChangeText={setCompany}
                />
                <Button
                  disabled={busy}
                  onPress={() =>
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
                    })
                  }
                >
                  Verify business
                </Button>
              </>
            )}
          </Panel>
        </>
      )}
    </ScrollView>
  );
}
