import { forwardRef, useImperativeHandle, useState } from 'react';
import NowNext from './NowNext';

/**
 * Now and next for the highlighted channel. The page calls show(stream) on its ref, so moving the
 * highlight draws only this again and not the whole list of channels.
 */
export default forwardRef(function ChannelGuide({ client }, ref) {
  const [stream, setStream] = useState(null);
  useImperativeHandle(ref, () => ({ show: setStream }), []);
  return <NowNext client={client} streamId={stream?.stream_id} name={stream?.name} />;
});
