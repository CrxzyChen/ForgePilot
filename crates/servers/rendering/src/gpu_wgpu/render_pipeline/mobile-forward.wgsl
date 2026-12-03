@group(1) @binding(0) var albedo: texture_2d<f32>;
@group(1) @binding(1) var material_sampler: sampler;
struct GrassTrail { actor:vec4<f32>, feet:array<vec4<f32>,8>, ages:array<vec4<f32>,8>, wind_clock:vec4<f32> }
@group(0) @binding(4) var<uniform> trail:GrassTrail;

fn leg_pressure(point:vec2<f32>, a:vec2<f32>, b:vec2<f32>) -> vec3<f32> {
    let axis=b-a;
    let closest=a+axis*clamp(dot(point-a,axis)/max(dot(axis,axis),0.00001),0.,1.);
    let away=point-closest;
    let distance=length(away);
    let pressure=1.-smoothstep(.035,.38,distance);
    return vec3<f32>((away/max(distance,.07)+axis/max(length(axis),.16)*.22)*pressure,pressure);
}
fn grass_contact(world:vec3<f32>, height:f32) -> vec3<f32> {
    let count=u32(trail.actor.w);
    if count==0u || distance(world.xz,trail.actor.xz)>4. || abs(world.y-height-trail.actor.y)>1.2 {return vec3(0.);}
    var previous=trail.feet[0]; var best=vec3(0.);
    for(var i=0u;i<count;i+=1u) {
        let pair=trail.feet[i];
        let left=leg_pressure(world.xz,previous.xy,pair.xy);
        let right=leg_pressure(world.xz,previous.zw,pair.zw);
        let weight=max(left.z,right.z);
        let fade=1.-smoothstep(.04,.92,trail.ages[i].x);
        let push=(left.xy+right.xy)/max(1.,left.z+right.z);
        if weight*fade>best.z {best=vec3(push*fade,weight*fade);}
        previous=pair;
    }
    let curve=height*height/(.30+height);
    return vec3(best.x*.82,-best.z*.62,best.y*.82)*curve;
}

struct VertexOutput {
    @builtin(position) clip: vec4<f32>,
    @location(0) world_and_roughness: vec4<f32>,
    @location(1) normal_and_metallic: vec4<f32>,
    @location(2) color: vec4<f32>,
    @location(3) uv_coverage: vec4<f32>,

}

fn meadow_merge(range:f32) -> f32 {
    return smoothstep(5.,21.,range);
}

// Instance emission shares the unused opaque alpha lane. A common exponent
// keeps dim navigation lights and bright lamps within the ES varying budget.
fn encode_emission(e: vec3<f32>) -> f32 {
    let peak = max(max(e.r,e.g),e.b);
    let exponent = clamp(ceil(log2(max(peak, 1./256.))), -8., 7.);
    let rgb = vec3<u32>(round(clamp(e * exp2(-exponent), vec3(0.), vec3(1.)) * 31.));
    return 1. + f32(rgb.r | (rgb.g << 5u) | (rgb.b << 10u) | (u32(exponent + 8.) << 15u));
}
fn decode_emission(lane: f32) -> vec3<f32> {
    let bits = u32(round(abs(lane)) - 1.);
    let rgb = vec3<u32>(bits & 31u, (bits >> 5u) & 31u, (bits >> 10u) & 31u);
    return vec3<f32>(rgb) * (exp2(f32(bits >> 15u) - 8.) / 31.);
}


fn project_vertex(
    position: vec3<f32>, normal: vec3<f32>, uv: vec2<f32>,
    mx: vec4<f32>, my: vec4<f32>, mz: vec4<f32>, translation: vec4<f32>, color: vec4<f32>, factors: vec3<f32>, band: vec4<f32>, emission: vec3<f32>,
) -> VertexOutput {
    let model = mat4x4<f32>(mx, my, mz, translation);
    var world = model * vec4<f32>(position, 1.0);
    var cover=1.;
    if band.x<0. && band.y<0. {
        let ground=grid_surface(albedo,world.xz,band.z<0.);
        cover=ground.y;
        world.y+=ground.x-(1.-cover)*max(0.,uv.y)*length(my.xyz);
    }
    let cofactors = mat3x3<f32>(cross(my.xyz,mz.xyz), cross(mz.xyz,mx.xyz), cross(mx.xyz,my.xyz));
    var transformed_normal = normalize(cofactors * normal * sign(dot(mx.xyz, cofactors[0])));
    var tint = color;
    if factors.x < 0.0 {
        let bent = sample_blade(world.xyz, transformed_normal, uv.x, uv.y * length(my.xyz)*cover, factors.x, vec3<f32>(climate.sky.wind.xy,select(0.,1.,climate.sky.zenith.w>1.5)),trail.wind_clock.x);
        var pressure=vec3(0.);
        if factors.x < -4. { pressure=grass_contact(world.xyz,uv.y*length(my.xyz)*cover); }
        world = vec4<f32>(bent.position+pressure, 1.0);
        transformed_normal = bent.normal;
        tint = vec4<f32>(color.rgb * bent.tint, color.a);
        if FILTER_MEADOW && band.x < 0. && band.y < 0. && factors.x < -4. {
            // A distant patch shows an average of sunlit tips and shaded bases.
            let range = distance(world.xz, scene.camera_position.xz);
            let merge = meadow_merge(range);
            tint = vec4<f32>(color.rgb * mix(bent.tint, vec3<f32>(0.84,0.90,0.81), merge),color.a);
            // Let the fine fringe settle into the ground cover while its roots
            // and the near folded silhouette stay on the authored terrain.
            world.y -= max(0.,uv.y) * length(my.xyz) * cover * 0.36 * merge;
        }
    }
    tint.a = select(1., -1., band.x<0. && band.y<0.) * encode_emission(emission);
    let surface=lod_surface(factors.z);
    let band_coverage=band_weights(band,world.xyz,scene.camera_position.xyz);
    let coverage=vec2<f32>(min(surface.y,band_coverage.x),max(surface.z,band_coverage.y));
    return VertexOutput(scene.view_projection * world, vec4<f32>(world.xyz,surface.x),
        vec4<f32>(transformed_normal, select(factors.y,select(-2.,-3.,band.x<0. && band.y<0. && band.z<0.),factors.x < -2.0)), tint, vec4<f32>(select(uv,vec2<f32>(cover,uv.y),band.x<0. && band.y<0. && band.z<0.),coverage));
}

struct MeshInput {
    @location(0) position: vec3<f32>, @location(1) normal: vec3<f32>, @location(2) uv: vec2<f32>,
    @location(3) mx: vec4<f32>, @location(4) my: vec4<f32>, @location(5) mz: vec4<f32>,
    @location(6) translation: vec4<f32>, @location(7) color: vec4<f32>, @location(8) factors: vec3<f32>, @location(13) band:vec4<f32>, @location(14) emission:vec3<f32>,
}

@vertex fn vertex(v: MeshInput) -> VertexOutput {
    return project_vertex(v.position,v.normal,v.uv,v.mx,v.my,v.mz,v.translation,v.color,v.factors,v.band,v.emission);
}

// A separate entry avoids specializing the wind and height-survey call graph
// in Vulkan drivers. Identical rigid transforms and packed interpolators.
@vertex fn solid_vertex(v:MeshInput)->VertexOutput {
    let model=mat4x4<f32>(v.mx,v.my,v.mz,v.translation);
    let world=model*vec4<f32>(v.position,1.);
    let cofactors=mat3x3<f32>(cross(v.my.xyz,v.mz.xyz),cross(v.mz.xyz,v.mx.xyz),cross(v.mx.xyz,v.my.xyz));
    let normal=normalize(cofactors*v.normal*sign(dot(v.mx.xyz,cofactors[0])));
    return VertexOutput(scene.view_projection*world,vec4(world.xyz,v.factors.z),
        vec4(normal,v.factors.y),vec4(v.color.rgb,encode_emission(v.emission)),vec4(v.uv,1.,0.));
}
@vertex fn skin_vertex(v: MeshInput,
    @location(9) joints0: vec4<u32>, @location(10) weights0: vec4<f32>,
    @location(11) joints1: vec4<u32>, @location(12) weights1: vec4<f32>
) -> VertexOutput {
    let pose=skin_pose(joints0,weights0,joints1,weights1);
    let position = (pose * vec4<f32>(v.position,1.0)).xyz;
    // Same scaled cofactor and singular-frame fallback as compute skinning.
    var normal = v.normal;
    let size = max(length(pose[0].xyz),max(length(pose[1].xyz),length(pose[2].xyz)));
    if size > 1e-20 {
        let a = pose[0].xyz/size; let b = pose[1].xyz/size; let c = pose[2].xyz/size;
        let cofactor = mat3x3<f32>(cross(b,c),cross(c,a),cross(a,b));
        let det = dot(a,cofactor[0]);
        let n = (cofactor * normal) * sign(det);
        if abs(det)>1e-8 && dot(n,n)>1e-20 {normal=normalize(n);}
    }
    return project_vertex(position,normal,v.uv,v.mx,v.my,v.mz,v.translation,v.color,v.factors,v.band,v.emission);
}



@fragment fn fragment(input: VertexOutput, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    // Only masked projected ground can cut out fully covered geometry. Keep
    // the ordinary full-coverage pipeline free of fragment kills for early Z.
    if (PROJECTED_ALBEDO_UNUSED || !FULL_COVERAGE) && input.normal_and_metallic.w< -2.5 && input.uv_coverage.x<0.14 {discard;}
    var rgb = vec3<f32>(1.);
    if !PROJECTED_ALBEDO_UNUSED {
        rgb = textureSample(albedo,material_sampler,input.uv_coverage.xy).rgb;
    }
    if !FULL_COVERAGE && !coverage_keep(input.uv_coverage.zw,input.clip.xy) {discard;}
    let emission=decode_emission(input.color.a);
    let base=input.color.rgb*select(rgb,vec3<f32>(1.),input.color.a<0.);
    let light = -normalize(scene.light_direction.xyz);
    let normal = normalize(select(-input.normal_and_metallic.xyz,input.normal_and_metallic.xyz,front));
    let metal = input.normal_and_metallic.w;
    var ambient = base * scene.ambient_and_intensity.x;
    let nl = dot(normal, light);
    // Metallic shares an interpolator with the normal. Perspective interpolation
    // can round the meadow tag (-2) to either side of its authored value.
    var diffuse = select(max(nl,0.0), meadow_diffuse(nl), metal < -1.5);
    var sky_normal = normal;
    if FILTER_MEADOW && metal < -1.5 && input.color.a < 0. {
        let range = distance(scene.camera_position.xz,input.world_and_roughness.xz);
        let merge = meadow_merge(range);
        diffuse = mix(diffuse,meadow_diffuse(light.y),merge);
        sky_normal = mix(normal,vec3<f32>(0.,1.,0.),merge);
    }
    // A wholly occluded surface receives only ambient, atmospheric and
    // emissive lighting. An unlit face cannot receive a sun shadow.
    let pbr=metal>=0.;
    let eye=scene.camera_position.xyz-input.world_and_roughness.xyz;
    let receives=select(diffuse>0.,nl>0. && dot(normal,eye)>0.,pbr);
    let visibility=surface_shadow_visibility(input.world_and_roughness.xyz,receives);
    var direct=vec3(0.);
    if visibility>0. && receives {
        direct=base*diffuse;
        if pbr {
            let view=eye/max(length(eye),.000001);
            direct=pbr_direct(base,normal,view,light,metal,input.world_and_roughness.w);
        }
        direct*=visibility;
    }
    if pbr {ambient*=1.-metal;}
    var reflected=vec3<f32>(0.);
    if MOBILE_ENVIRONMENT && pbr {
        reflected=mobile_environment_light(base,normal,eye/max(length(eye),.000001),metal,input.world_and_roughness.w);
    }
    if climate.sky.zenith.w > .5 {
        let sky=climate.sky;
        let indirect=base*day_sky_irradiance(sky,sky_normal)*sky.ground.w;
        let wet=1.-sky.weather.z*.15;
        let lit=wet*(base*scene.ambient_and_intensity.x+indirect+direct*scene.light_color.rgb*scene.ambient_and_intensity.y);
        let meters=length(scene.camera_position.xyz-input.world_and_roughness.xyz);
        let haze=(1.-exp(-max(0.,meters-90.)*(.00023+.00021*sky.weather.x)))*.67;
        return vec4<f32>(mix(lit+emission+reflected,sky.horizon.rgb*(.76+.12*sky.sun_color.w),haze),1.);
    }
    return vec4<f32>(emission + scene.light_color.rgb * (ambient + direct * scene.ambient_and_intensity.y) + reflected, 1.0);
}
