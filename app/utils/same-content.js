/** Whether two texts are the same, or the same JSON written differently. */
export default function sameContent(a, b) {
  const normalize = content => {
    try {
      return JSON.stringify(typeof content === 'string' ? JSON.parse(content) : content);
    } catch (error) {
      return content;
    }
  };
  return a === b || normalize(a) === normalize(b);
}
