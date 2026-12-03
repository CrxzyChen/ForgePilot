## Native mixed preset

New empty projects select `game-project/8` and a mixed scene. Objects share
hierarchy and activation, with independent 2D/3D affine transforms. Add the
transform and camera components needed by each dimensional group; missing local
transforms are identity, not conversions between coordinate spaces. The renderer
uses independent cameras and draws 3D before the 2D overlay, regardless of the
2D numeric layer. An object can carry both supported render groups.

Spatial queries require `space: "2d" | "3d"` and echo it in the result. Use the
installed shared Game SDK and discovery contract. Resources and at most one
2D or 3D physics solver are explicit selections; simultaneous dual solvers are
not supported. Physical saves require the installed host contract described in
the gameplay skill. A 2D overlay is not the native game-UI adapter.
This preset does not certify complete mixed rendering, AI journeys or performance.
