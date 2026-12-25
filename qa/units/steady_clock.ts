// Stops the clock cannon-es reads, for tests that step a world.
//
// `world.step(fixed, dt, max)` times itself, and gives up on a frame's
// remaining substeps once they have taken longer than the frame is meant to
// last. That is right in a game. In a test it makes the result depend on how
// busy the machine is: Tilt Maze's cap control lost substeps when the unit
// files shared the CPU with something else, the ball never got up to speed,
// and the check failed with nothing wrong.
//
// Import it first, for what it does. cannon looks the clock up at each call.
performance.now = () => 0

export {}
