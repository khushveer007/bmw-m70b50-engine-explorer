# Display batching

The editable assembly supplies world matrices, geometry, material assignments and part identities. The display scene wraps that geometry in draw objects dedicated to rendering. Selection continues to raycast the original part meshes and rejects hits outside the active clipping planes.

Opaque meshes that share a geometry, material and render settings use an instance group if at least three qualify. The instance matrices are rewritten from the base transforms and uploaded when their floating-point representation changes. Three.js recalculates the group's bounding sphere when needed. For unique geometry with compatible vertex attributes and render settings, local meshes under one parent are merged. Their render copy follows the parent's absolute pose, including explosion motion. If a merged mesh changes its own local transform, it goes back to a separate mesh. Transparent meshes preserve independent depth sorting. Dynamic spring geometry stays on individual render meshes and shares its buffers with the source scene.

The display owns the GPU resources for its instance groups and merged buffers. Refresh releases these resources and builds new groups for the visible materials and parts. It continues to share the source materials and geometry buffers. Changing a clipping-plane equation alone does not require rebuilding the groups.

Run `npx tsx scripts/check-display.ts` for the Node-level picking and pose tests and 300-frame CPU synchronization measurements. The current timing report describes the assembly at test time. Browser presentation time, hardware-specific frame throughput and shadow passes use separate measurements.
