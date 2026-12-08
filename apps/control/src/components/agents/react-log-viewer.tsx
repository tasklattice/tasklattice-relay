import { LazyLog, ScrollFollow } from "@melloware/react-logviewer";

export default function ReactLogViewer({
  live,
  text,
  wrapLines = true,
}: {
  live: boolean;
  text: string;
  wrapLines?: boolean;
}) {
  return (
    <ScrollFollow
      startFollowing={live}
      render={({ follow, onScroll }) => (
        <LazyLog
          text={text}
          follow={live && follow}
          onScroll={onScroll}
          enableLineNumbers
          extraLines={1}
          height="auto"
          width="100%"
          rowHeight={22}
          selectableLines
          wrapLines={wrapLines}
          style={{
            backgroundColor: "#111216",
            color: "#e4e4e7",
            fontFamily:
              '"SFMono-Regular", "Cascadia Code", "Roboto Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace',
            fontSize: "12px",
          }}
        />
      )}
    />
  );
}
