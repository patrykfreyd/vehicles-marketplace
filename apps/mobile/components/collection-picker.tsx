import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  Button,
  Input,
  Modal,
  ModalTitle,
  rnStyle,
  showToast,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import {
  ApiErrorSchema,
  CollectionSchema,
  CollectionsResponseSchema,
  type Collection,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../lib/api-client';

export function CollectionPicker({ listingId }: { listingId: string }) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const fail = (error: unknown, fallback: string) =>
    showToast('error', ApiErrorSchema.safeParse(error).data?.message ?? fallback);
  async function show() {
    setOpen(true);
    setLoading(true);
    const result = await apiClient.GET('/api/v1/collections');
    setLoading(false);
    if (!result.response.ok) return fail(result.error, 'Could not load collections.');
    setCollections(CollectionsResponseSchema.parse(result.data).items);
  }
  async function add(id: string) {
    const result = await apiClient.POST('/api/v1/collections/{id}/items/{listingId}', {
      params: { path: { id, listingId } },
    });
    if (!result.response.ok) return fail(result.error, 'Could not add this car.');
    showToast('success', 'Car added to collection.');
    setOpen(false);
  }
  async function create() {
    if (!name.trim()) return;
    const result = await apiClient.POST('/api/v1/collections', { body: { name } });
    if (!result.response.ok) return fail(result.error, 'Could not create collection.');
    setName('');
    await add(CollectionSchema.parse(result.data).id);
  }
  return (
    <>
      <Button variant="secondary" onPress={() => void show()}>
        Add to collection
      </Button>
      <Modal open={open} onOpenChange={setOpen}>
        <ModalTitle>Add to collection</ModalTitle>
        <View style={rnStyle({ gap: 8, marginTop: 12 })}>
          {loading ? (
            <Text style={rnStyle({ color: tokens.text })}>Loading collections…</Text>
          ) : (
            collections.map((collection) => (
              <Button
                key={collection.id}
                variant="secondary"
                onPress={() => void add(collection.id)}
              >{`${collection.name} (${collection.itemCount})`}</Button>
            ))
          )}
          <Input
            accessibilityLabel="New collection name"
            placeholder="Create new"
            value={name}
            maxLength={80}
            onChangeText={setName}
          />
          <Button disabled={!name.trim()} onPress={() => void create()}>
            Create & add
          </Button>
        </View>
      </Modal>
    </>
  );
}
