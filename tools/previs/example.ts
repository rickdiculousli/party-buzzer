import { box, glow, guy, light, look, post, sky, type Section } from '#core/tools/previs/kit.ts'

export default [{
  title: 'Example',
  ideas: [{
    name: 'Musical chairs',
    line: 'One stool too few, and the music just stopped.',
    control: 'Lean to run, tap to sit',
    pad: { lean: true, thumb: 'tap' },
    round: 'Four songs of about 15 seconds. The music stops at a different moment each time.',
    pays: '40 a song for a seat',
    weak: 'Whoever stands still by a stool wins, so everyone has to be kept running.',
    pick: true,
    scene(scene, camera) {
      sky(scene, '#3d2b52', '#c96f5b')
      light(scene)
      scene.add(box(40, 0.2, 30, '#7a4a38', 0, -0.1, 0), post(5.6, 5.6, 0.06, '#c9a05a', 0, 0.02, 0))
      for (const [i, x] of [-2.6, 0, 2.6].entries()) scene.add(post(0.55, 0.45, 0.8, i === 1 ? glow('#ffd76a', 0.7) : '#e8dcc4', x, 0.4, 0))
      scene.add(
        guy('A', { x: -2.6, y: 0.45, arms: 'up' }), guy('B', { x: -0.75, z: 0.5, turn: 1.1, tip: -0.3, run: 1, arms: 'fore' }),
        guy('C', { x: 0.85, z: 0.35, turn: -1.2, tip: 0.3, run: 1, arms: 'fore' }), guy('D', { x: 4.6, z: 1.2, turn: -1.4, run: 1.4, arms: 'out' }),
      )
      look(camera, [0, 5, 11.5], [0.4, 0.8, 0], 38)
    },
  }],
}] satisfies Section[]
