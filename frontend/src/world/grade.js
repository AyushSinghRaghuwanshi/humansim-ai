// A free colour grade, folded into the tone-mapping step every material already runs, so it
// costs no extra pass: a little more saturation and contrast after ACES, for a warm, sunny
// look rather than a pastel one. Imported once before any shader compiles.
import * as THREE from 'three';

const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
if (!chunk.includes('HumanSimGrade')) {
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk
    .replace('vec3 ACESFilmicToneMapping( vec3 color ) {', 'vec3 ACESFilmicBase( vec3 color ) {')
    .concat(`
// HumanSimGrade
vec3 ACESFilmicToneMapping( vec3 color ) {
	vec3 c = ACESFilmicBase( color );
	float luma = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
	c = mix( vec3( luma ), c, 1.32 );
	c = saturate( c );
	// Gentle S-curve: deeper shadows, same highlights.
	return mix( c, c * c * ( 3.0 - 2.0 * c ), 0.3 );
}
`);
}
